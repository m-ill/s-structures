"""Plane-stress comparisons in N, m, s. DOFs are global x and vertical z."""
import math
import openseespy.opensees as ops


def wall_period(nx):
    ops.wipe()
    ops.model("basic","-ndm",2,"-ndf",2)
    ops.nDMaterial("ElasticIsotropic",1,30e9,.2)
    ny=2*nx
    dx,dz=3/nx,9/ny
    def tag(i,j):
        return 1+j*(nx+1)+i
    for j in range(ny+1):
        for i in range(nx+1):
            n=tag(i,j)
            ops.node(n,i*dx,j*dz)
            if j==0:
                ops.fix(n,1,1)
            area=dx*dz*(.5 if i in (0,nx) else 1)*(.5 if j in (0,ny) else 1)
            ops.mass(n,24000/9.80665*.2*area,0)
    for j in range(ny):
        for i in range(nx):
            ops.element("enhancedQuad",1+j*nx+i,tag(i,j),tag(i+1,j),tag(i+1,j+1),tag(i,j+1),
                        .2,"PlaneStress",1)
    return 2*math.pi/math.sqrt(ops.eigen(1)[0])


def elliptic_membrane():
    ops.wipe()
    ops.model("basic","-ndm",2,"-ndf",2)
    ops.nDMaterial("ElasticIsotropic",1,210e9,.3)
    na,nr=96,48
    def tag(i,j):
        return 1+j*(na+1)+i
    def coord(i,j):
        theta=i*math.pi/(2*na)
        return (2+1.25*j/nr)*math.cos(theta),(1+1.75*j/nr)*math.sin(theta)
    for j in range(nr+1):
        for i in range(na+1):
            ops.node(tag(i,j),*coord(i,j))
            if i in (0,na):
                ops.fix(tag(i,j),int(i==na),int(i==0))
    for j in range(nr):
        for i in range(na):
            ops.element("quad",1+j*na+i,tag(i,j),tag(i,j+1),tag(i+1,j+1),tag(i+1,j),
                        .1,"PlaneStress",1)
    ops.timeSeries("Linear",1)
    ops.pattern("Plain",1,1)
    for i in range(na):
        theta=(i+.5)*math.pi/(2*na)
        nx,nz=math.cos(theta)/3.25,math.sin(theta)/2.75
        half=10e6*.1*math.dist(coord(i,nr),coord(i+1,nr))/(2*math.hypot(nx,nz))
        for n in (tag(i,nr),tag(i+1,nr)):
            ops.load(n,half*nx,half*nz)
    ops.constraints("Plain")
    ops.numberer("RCM")
    ops.system("UmfPack")
    ops.algorithm("Linear")
    ops.integrator("LoadControl",1)
    ops.analysis("Static")
    if ops.analyze(1)!=0:
        raise RuntimeError("Elliptic membrane analysis failed")
    # Bilinear extrapolation from four Gauss points to (-1,-1), point D.
    a,b=(1+math.sqrt(3))/2,(1-math.sqrt(3))/2
    weights=(a*a,a*b,b*b,a*b)
    return sum(w*ops.eleResponse(1,"material",i,"stress")[1] for i,w in enumerate(weights,1))/1e6
