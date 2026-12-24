"""Closed-form and symmetry tests for the full-contact sliding study.

Run from repo root with python -B tools/elastic/rc34-slide-tests.py
"""
from math import isclose, sqrt
from pathlib import Path
from random import Random
import runpy

s=runpy.run_path(str(Path(__file__).with_name("rc34-slide.py")))
bound,cells=s['bound'],s['cells']


def close(x,y,tol=2e-10):
    if not isclose(x,y,rel_tol=tol,abs_tol=tol):
        raise ValueError((x,y))


B,L=4.24,3.178
rng=Random(34)
for sample in range(90):
    ex,ey=rng.uniform(-.08,.08)*B,rng.uniform(-.08,.08)*L
    hx,hy,N=8+rng.random()*18,rng.random()*10-5,160+rng.random()*400
    H=sqrt(hx**2+hy**2)
    T=rng.uniform(-.14,.14)*H
    tiles=list(cells(B,L,ex,ey,hx/H,hy/H,8))
    close(sum(p for p,a,b,var in tiles),1)
    close(sum(p*a for p,a,b,var in tiles),0)
    close(sum(p*b for p,a,b,var in tiles),0)
    close(sum(p*(a*a+b*b+var) for p,a,b,var in tiles),(B*B+L*L)/12-ex**2-ey**2)
    pure=bound(B,L,N,ex,ey,hx,hy,0,8)
    close(pure['muLower'],H/N)
    close(pure['muUpper'],H/N)
    x=bound(B,L,N,ex,ey,hx,hy,T,8)
    if x['muLower']<H/N-1e-12 or x['muUpper']<x['muLower']:
        raise ValueError('interval')
    for args in ((L,B,N,ey,ex,hy,hx,-T),(B,L,N,-ex,ey,-hx,hy,-T),(B,L,N*1.6,ex,ey,hx*1.6,hy*1.6,T*1.6)):
        y=bound(*args,8)
        close(x['muLower'],y['muLower'])
        close(x['muUpper'],y['muUpper'])
    fine=bound(B,L,N,ex,ey,hx,hy,T,16)
    if fine['muLower']<x['muLower']-1e-10 or fine['muUpper']>x['muUpper']+1e-10:
        raise ValueError('refinement')
print('90 randomized cases passed: pressure cell moments, translation, reflection, scaling, rotation and refinement')
