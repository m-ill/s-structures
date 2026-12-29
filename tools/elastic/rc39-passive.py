"""C39 only. Optional fixed-Pu beam hinge comparison, kN and m.
No installation, output files or transfer to the design ledger.
"""
import argparse
import json
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[2]
SOURCE = "960f63a3a64465842c4d345c699fcf5a587c3da05a429939081bc3b98161eadb"

# Read member maps, local elastic matrices and signed reference forces from
# the actual application. No temporary Book and no replacement input model.
EXTRACT = """
import {trial39,C39} from './src/design/rc39/model.js';
import {frameHash} from './src/design/rc31/analysis.js';
import {frame35,solve35} from './src/design/rc31/rc35Frame.js';
import {transferSolver,transfer35} from './src/design/rc31/rc35Transfer.js';
import {storyResults} from './src/design/rc31/rc35Stories.js';
import {sections35,effectiveLengths} from './src/design/rc31/rc35Limits.js';
import {studyCases} from './src/design/rc31/rc35Models.js';
import {localK12} from './src/solver/linear3dElement.js';
import {localCompressionGeometricStiffness12} from './src/solver/geometricStiffness.js';
import {sectionMembers} from './src/design/rc31/rc34SeismicJointSection.js';
import {geometry39} from './src/design/rc39/bounds.js';
const m=trial39(),frame=frame35(m),solver=transferSolver(frame);
const geometry=effectiveLengths(frame,sections35(m)),members=sectionMembers(m,'D16');
const dead=solve35(frame,{model:m,combo:m.loadCombinations.find(c=>c.id==='D-ONLY')},8).first;
const posts=frame.columns.map(e=>{
 const {E,G,A,Iy,Iz,J}=e.properties,L=e.L/8;
 const t={enabled:true,phiY:e.shear.phiY*64,phiZ:e.shear.phiZ*64};
 return {id:e.m.id,map:e.B,L:e.L,kb:e.kb,k:localK12(E,G,A,Iy,Iz,J,L,t.phiY,t.phiZ),
  g:localCompressionGeometricStiffness12(1,L,t)};
});
const beams=frame.beams.map(e=>{
 const p=members.get(e.m.id),g=geometry39(p,p.axis);
 return {id:p.id,L:e.L,B:p.B,H:p.H,map:e.B,kt:e.kb[3],
  cap:Math.max(...g.faces.map(x=>x.intercept))/1e6,
  kb:[5,11].map(i=>[5,11].map(j=>e.kb[i].reduce((s,v,k)=>s+v*e.B[j][k],0)))};
});
const cases=studyCases(m,true).map(c=>{
 const a=solve35(frame,c,8);
 const sway=transfer35(frame,solver,a,storyResults(frame,c,geometry,a,dead));
 const state=s=>({beams:beams.map(b=>Array.from(s.end.get(b.id))),
  posts:posts.map(p=>Array.from(s.end.get(p.id)))});
 return {key:c.comboId+'|'+Math.round(c.offset*100),u:Array.from(a.direct.u),
  direct:state(a.direct),sway:state(sway)};
});
if(frameHash(m)!==C39)throw Error('Source mismatch');
process.stdout.write(JSON.stringify({source:C39,posts,beams,cases}));
"""


def need(condition, label):
    if not condition:
        raise ValueError(label)


def screen(data):
    import numpy as np

    need(data["source"] == SOURCE, "C39 source")
    posts, beams, cases = map(data.get, ("posts", "beams", "cases"))
    need(len(posts) == 18 and len(beams) == 21 and len(cases) == 100
         and len({c["key"] for c in cases}) == 100, "coverage")
    post_ids = [p["id"] for p in posts]
    beam_ids = [b["id"] for b in beams]
    need(post_ids == [f"C{i}{j}{k}" for i in (1, 2, 3) for j in (0, 1) for k in (0, 1, 2)]
         and [b[2] for b in beam_ids] == list("1"*7+"2"*7+"3"*7), "member order")
    arr = lambda records, name: np.array([r[name] for r in records], dtype=float)
    bc, bb = arr(posts, "map"), arr(beams, "map")
    kb0, k, kg = arr(posts, "kb"), arr(posts, "k"), arr(posts, "g")
    torsion = arr(beams, "kt")
    length, height = arr(beams, "L"), arr(posts, "L")
    a = .45
    limits = arr(beams, "cap")
    B, H = arr(beams, "B"), arr(beams, "H")
    # Force variables are the two signed local end moments of each beam.
    # Fixed vertical reactions constrain their sums but not the end split.
    rot = bb[:, [5, 11], :].reshape(42, 63)
    incidence = np.repeat((bb[:, 1]-bb[:, 7]).T/length, 2, axis=1)
    need(np.linalg.matrix_rank(incidence) == 15, "vertical equilibrium")
    N = np.linalg.svd(incidence)[-1][15:].T
    flex = np.zeros((42, 42))
    for j, block in enumerate(np.linalg.inv(arr(beams, "kb"))):
        flex[2*j:2*j+2, 2*j:2*j+2] = block
    face_map = np.eye(2)[None]-a/length[:, None, None]
    maximum = 0.

    def residual(x):
        nonlocal maximum
        maximum = max(maximum, float(np.max(abs(x))))
        need(np.isfinite(x).all() and maximum < 1.e-6, "equilibrium, work or bound")

    def condensed(P):
        # Three balanced midpoint eliminations for eight Timoshenko segments.
        r = k-kg*P[:, None, None]
        for _ in range(3):
            x, y, z, w = r[:, :6, :6], r[:, :6, 6:], r[:, 6:, :6], r[:, 6:, 6:]
            blank = np.zeros_like(x)
            r = (np.block([[x, blank], [blank, w]])
                 - np.concatenate((y, z), 1)@np.linalg.solve(x+w, np.concatenate((z, y), 2)))
        return r@bc

    def run(case, route):
        direct = route == "direct"
        state = case[route]
        f, p = np.array(state["beams"]), np.array(state["posts"])
        P = p[:, 0]
        need(min(P) >= 40 and max(P) <= 600, "fixed compression")
        kb = condensed(P) if direct else kb0
        if direct:
            residual(kb@np.array(case["u"])-p)
        K = bc.reshape(-1, 63).T@kb.reshape(-1, 63)+(bb[:, 3]-bb[:, 9]).T@torsion
        residual(K-K.T)
        np.linalg.cholesky(K)
        du = -np.linalg.solve(K, rot.T)
        residual(K@du+rot.T)
        response = kb@du
        residual(response[:, 0, :]@N)
        for s, t, sign in [(1, 5, 1), (2, 4, -1)]:
            gap = (bc[:, s+6]-bc[:, s])@du
            residual(response[:, t]+response[:, t+6]-sign*height[:, None]*response[:, s]
                     + (sign*P[:, None]*gap if direct else 0))
        # Incremental compatibility gives gamma = -D z. The virtual
        # end vector m-g reproduces physical moments at the two faces.
        m0 = f[:, [5, 11]].ravel()
        w = (f[:, 1]+f[:, 7])/length
        g = np.outer(w*a*(length-a)/2, [1, -1]).ravel()
        residual(f[:, 5]+f[:, 11]-(f[:, 1]-f[:, 7])*length/2)
        check_faces = np.c_[f[:, 5]-a*f[:, 1]+w*a*a/2, f[:, 11]+a*f[:, 7]-w*a*a/2]
        residual((face_map@(m0-g).reshape(21, 2, 1)).reshape(21, 2)-check_faces)
        need((abs(check_faces) < limits[:, None]).all(), "reference faces")
        D = flex-rot@du
        residual(D-D.T)
        L = np.linalg.cholesky(N.T@D@N)
        J = N@np.linalg.inv(L.T)
        centre = -.5*J@(J.T@D@(m0-g))
        radius = np.sqrt(centre@D@centre)
        residual(J.T@D@J-np.eye(27))
        residual(incidence@centre)
        residual(incidence@J)

        def bounds(A, b):
            return abs(b+A@centre)+radius*np.linalg.norm(A@J, axis=-1)

        mx = bounds(response, p)
        need((mx+1.e-8 >= abs(p)).all(), "reference inside")
        c = np.vstack((response[:, 3, :], torsion@du))
        t0 = np.r_[p[:, 3], f[:, 3]]
        T = bounds(c, t0)
        threshold = .75*np.sqrt(40)*1000/12*np.r_[
            .9**4/3.6*np.sqrt(1+P/(810*np.sqrt(40)/3)), (B*H)**2/(2*(B+H))]
        ratio = T/threshold
        need(max(ratio) < 1, "conditional torsion threshold")
        # Independent sign check. A point on the boundary attains its
        # predicted torque. Relax the final-work sign and exhibit a point
        # above one threshold under the same equilibrium constraints.
        offset = t0+c@centre
        coeff = c@J
        scale = np.linalg.norm(coeff, axis=1)
        need(min(scale) > 0, "torque directions")
        adverse = (1.01*threshold-abs(offset))/scale
        witness = None
        for idx, r in [(np.argmax(ratio), radius), (np.argmin(adverse), min(adverse))]:
            sign = 1 if offset[idx] >= 0 else -1
            z = centre+J@(sign*r*coeff[idx]/scale[idx])
            gamma = -D@z
            face = (face_map@(m0+z-g).reshape(21, 2, 1)).reshape(21, 2)
            hinge = (np.linalg.inv(face_map)@gamma.reshape(21, 2, 1)).reshape(21, 2)
            work = float(np.sum(face*hinge))
            actual = abs(t0[idx]+c[idx]@z)
            residual(work-(m0+z-g)@gamma)
            residual(work-(radius**2-r**2))
            residual(incidence@z)
            residual(K@(du@z)+rot.T@z)
            if r == radius:
                residual(actual-T[idx])
            else:
                residual(actual-1.01*threshold[idx])
                face_ratio = float(np.max(abs(face)/limits[:, None]))
                need(work < 0 and face_ratio < 1, "negative work counterexample")
                witness = dict(key=case["key"], member=(post_ids+beam_ids)[idx],
                               workKNm=work, peakHingeRad=float(np.max(abs(hinge))),
                               faceRatio=face_ratio, T=float(actual), limit=float(threshold[idx]))
        return dict(shear=mx[:, 1:3].reshape(3, 12).max(axis=1),
                    endMoment=mx[:, [4, 5, 10, 11]].reshape(3, 24).max(axis=1),
                    columnTorque=T[:18].reshape(3, 6).max(axis=1),
                    beamTorque=T[18:].reshape(3, 7).max(axis=1),
                    thresholdRatio=[max(ratio[:18]), max(ratio[18:])]), witness

    result = {"source": SOURCE, "conditional": True, "designTransfer": False}
    for route in ("direct", "sway"):
        values, witnesses = zip(*(run(c, route) for c in cases))
        peaks = {k: np.max([v[k] for v in values], axis=0).tolist() for k in values[0]}
        need(82 < peaks["shear"][1] < 83 and 28 < peaks["columnTorque"][1] < 29,
             "C39 regression")
        result[route] = dict(cases=len(values), peaks=peaks,
                             counterexample=max(witnesses, key=lambda x: x["workKNm"]))
    result["maxResidual"] = maximum
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--node", default="node")
    parser.add_argument("--check", required=True, action="store_true")
    args = parser.parse_args()
    raw = subprocess.check_output([args.node, "--no-maglev", "--single-threaded-gc",
                                   "--input-type=module", "-e", EXTRACT], cwd=ROOT)
    print(json.dumps(screen(json.loads(raw)), indent=2, allow_nan=False))
