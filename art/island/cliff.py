"""Broken rock for the cliffs, as a picture of heights that repeats without a seam.

    pip install numpy scipy pillow && python3 art/island/cliff.py assets/island/cliff.webp
"""
import sys

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter
from scipy.spatial import cKDTree
N=1024; rng=np.random.default_rng(5)
yy,xx=np.mgrid[0:N,0:N].astype(np.float32)/N
def noise(beta,lo=1,hi=512,stretch=1.):
    f=np.fft.fftfreq(N)*N; fx,fy=np.meshgrid(f,f); r=np.sqrt((fx*stretch)**2+fy**2); r[0,0]=1
    a=np.where((r>=lo)&(r<=hi),r**-beta,0); p=np.fft.fft2(rng.standard_normal((N,N)))
    n=np.real(np.fft.ifft2(p*a)); return ((n-n.mean())/n.std()).astype(np.float32)
def blocks(count,sx,warp,seed):
    r=np.random.default_rng(seed); pts=r.random((count,2)); 
    tiles=np.concatenate([pts+[i,j] for i in(-1,0,1) for j in(-1,0,1)]); ids=np.tile(np.arange(count),9)
    s=np.array([1,sx]); t=cKDTree(tiles*s)
    q=np.stack([xx+warp*w1,yy+warp*w2],-1).reshape(-1,2)
    d,i=t.query(q*s,k=2,workers=-1)
    tilt=r.normal(0,1,(count,2)); off=r.random(count)
    a=i[:,0]; rel=q-tiles[a]
    size=1/np.sqrt(count)
    h=off[ids[a]]+(rel*tilt[ids[a]]).sum(1)/size*.55
    crack=(d[:,1]-d[:,0])/size
    return h.reshape(N,N).astype(np.float32),crack.reshape(N,N).astype(np.float32)
w1=noise(1.6,2,200);w2=noise(1.6,2,200)
H=np.zeros((N,N),np.float32)
for c,sx,wp,amp,s in[(26,.6,.012,1.,1),(130,.7,.007,.5,2),(700,.8,.003,.2,3)]:
    h,k=blocks(c,sx,wp,s); H+=amp*h; H-=amp*.9*np.exp(-(k/.07)**2)
H+=noise(1.5,3,60,.35)*.16+noise(1.35,20,400)*.05
H=gaussian_filter(H,.8,mode='wrap')
lo,hi=np.percentile(H,[.3,99.7]);H=np.clip((H-lo)/(hi-lo),0,1)
Image.fromarray((H*255).astype('uint8')).save(sys.argv[1],quality=88,method=6)
