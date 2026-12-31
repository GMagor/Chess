// WebGL2 renderer: skinned figures, soft shadows, polished-marble reflections, castle terrace, particles.
'use strict';
const TILE = 1.12;
const V3 = {
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  norm: a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l] }, mix: (a, b, t) => a.map((v, i) => v + (b[i] - v) * t)
};
const M4 = {
  mul(a, b) { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s } return o },
  persp(f, asp, n, r) { const t = 1 / Math.tan(f / 2); return new Float32Array([t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (r + n) / (n - r), -1, 0, 0, 2 * r * n / (n - r), 0]) },
  ortho(l, r, b, t, n, f) { return new Float32Array([2 / (r - l), 0, 0, 0, 0, 2 / (t - b), 0, 0, 0, 0, -2 / (f - n), 0, -(r + l) / (r - l), -(t + b) / (t - b), -(f + n) / (f - n), 1]) },
  look(e, c, u) { const z = V3.norm(V3.sub(e, c)), x = V3.norm(V3.cross(u, z)), y = V3.cross(z, x); return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -V3.dot(x, e), -V3.dot(y, e), -V3.dot(z, e), 1]) }
};

const COMMON = `#version 300 es
precision highp float; precision highp int; precision highp sampler2DShadow;
const vec3 SUN=normalize(vec3(.62,.72,-.24)); const vec3 SUNC=vec3(3.5,3.0,2.35);
float h13(vec3 p){p=fract(p*.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);}
float n3(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(h13(i),h13(i+vec3(1,0,0)),f.x),mix(h13(i+vec3(0,1,0)),h13(i+vec3(1,1,0)),f.x),f.y),mix(mix(h13(i+vec3(0,0,1)),h13(i+vec3(1,0,1)),f.x),mix(h13(i+vec3(0,1,1)),h13(i+1.),f.x),f.y),f.z);}
float fbm(vec3 p){return n3(p)*.5+n3(p*2.03+7.1)*.25+n3(p*4.1+3.3)*.125+n3(p*8.2)*.0625;}
vec3 sky(vec3 d){float y=d.y;vec3 c=mix(vec3(.98,.80,.62),vec3(.36,.58,.82),smoothstep(-.02,.26,y));c=mix(c,vec3(.13,.28,.50),smoothstep(.2,.95,y));float s=max(dot(d,SUN),0.);return c+vec3(1.,.72,.4)*(pow(s,6.)*.35+pow(s,90.)*1.2);}
vec3 env(vec3 d,float r){vec3 g=mix(vec3(.34,.29,.25),vec3(.62,.55,.47),clamp(-d.y*1.2,0.,1.));float e=.04+r*.5;vec3 s=sky(vec3(d.x,max(d.y,0.),d.z));float wall=smoothstep(.0,.05,d.y)*smoothstep(.20,.15,d.y);s=mix(s,vec3(.33,.27,.25),wall*.55*(1.-r));return mix(g,s,smoothstep(-e,e,d.y));}
vec3 tone(vec3 c){c*=.72;c=max(mix(vec3(dot(c,vec3(.3,.59,.11))),c,1.16),0.);c=(c*(2.51*c+.03))/(c*(2.43*c+.59)+.14);return pow(clamp(c,0.,1.),vec3(1./2.2));}`;
const SHADOW = `
uniform sampler2DShadow uSh; uniform mat4 uSVP; uniform float uShT;
float shadow(vec3 w,vec3 n){vec4 q=uSVP*vec4(w+n*.018,1.);vec3 p=q.xyz*.5+.5;if(p.x<0.||p.x>1.||p.y<0.||p.y>1.)return 1.;p.z-=.0008;float s=0.;float a=h13(floor(gl_FragCoord.xyx))*1.57;mat2 r=mat2(cos(a),sin(a),-sin(a),cos(a));
 const vec2 o[6]=vec2[6](vec2(.0,.45),vec2(.9,.2),vec2(-.75,.7),vec2(-.6,-.55),vec2(.35,-.95),vec2(1.3,-.9));for(int i=0;i<6;i++)s+=texture(uSh,vec3(p.xy+r*o[i]*uShT*1.5,p.z));return s/6.;}
vec3 pbr(vec3 alb,float met,float ro,vec3 N,vec3 V,float sh,float ao){float a=max(ro*ro,.012);vec3 H=normalize(SUN+V);float nl=max(dot(N,SUN),0.),nv=max(dot(N,V),.001),nh=max(dot(N,H),0.),vh=max(dot(V,H),0.);
 vec3 f0=mix(vec3(.04),alb,met);float d=nh*nh*(a*a-1.)+1.;float D=a*a/(3.1416*d*d);float k=(ro+1.);k=k*k/8.;float G=1./((nl*(1.-k)+k)*(nv*(1.-k)+k)*4.);vec3 F=f0+(1.-f0)*pow(1.-vh,5.);
 vec3 dir=((1.-F)*(1.-met)*alb/3.1416+min(D,60.)*G*F)*nl*SUNC*sh;
 vec3 amb=mix(vec3(.34,.27,.23),vec3(.46,.57,.74),N.y*.5+.5)*.78; vec3 fr=f0+(max(vec3(1.-ro),f0)-f0)*pow(1.-nv,5.);
 vec3 R=reflect(-V,N);float so=clamp(ao*1.25,0.,1.);return dir+alb*(1.-met)*amb*ao+env(R,ro)*fr*so*mix(1.,.55,ro)*(met>.5?1.15:.8);}`;

const FIG_VS = `
layout(location=0) in vec4 aP; layout(location=1) in vec3 aN; layout(location=2) in uint aM; layout(location=3) in uvec4 aB; layout(location=4) in vec4 aW;
uniform vec4 uB[90]; uniform mat4 uVP; uniform float uMir; out vec3 vW,vN,vP; out vec3 vBN; out float vA; flat out int vM;
void main(){vec4 p=vec4(aP.xyz/8192.,1.);vec4 a=vec4(0),b=vec4(0),c=vec4(0);for(int i=0;i<4;i++){int k=int(aB[i])*3;float w=aW[i];a+=uB[k]*w;b+=uB[k+1]*w;c+=uB[k+2]*w;}
 vW=vec3(dot(a,p),dot(b,p),dot(c,p));vN=vec3(dot(a.xyz,aN),dot(b.xyz,aN),dot(c.xyz,aN));vP=p.xyz;vBN=aN;vA=aP.w/8192.;vM=int(aM);if(uMir>.5){vW.y=-vW.y;vN.y=-vN.y;}gl_Position=uVP*vec4(vW,1.);}`;
const CUT = `
uniform float uFade,uDis;
bool cutout(vec3 p,out float edge){edge=0.;if(uFade<1.){vec2 q=mod(floor(gl_FragCoord.xy),4.);float b=mod(q.x*2.+q.y*3.+floor(q.x*.5)*5.+floor(q.y*.5)*7.,16.)/16.;if(b>=uFade)return true;}
 if(uDis>0.){float n=fbm(p*9.)*1.05+ (1.-p.y*.5)*.0;float t=uDis*1.05;if(n<t)return true;edge=smoothstep(.055,.0,n-t)*step(.001,uDis);}return false;}`;
const FIG_FS = `
in vec3 vW,vN,vP,vBN; in float vA; flat in int vM; out vec4 o;
uniform vec4 uPal[20]; uniform vec3 uCam,uEye; uniform float uMir,uEyeS,uGlow; uniform vec3 uTint;${SHADOW}${CUT}
float H(vec3 p,vec3 n,int m,out float mask){mask=0.;vec2 uv=abs(n.x)>abs(n.z)?p.zy:p.xy;
 if(m==7){vec2 q=uv*vec2(300.,340.);float r=floor(q.y/3.1416);q.x+=mod(r,2.)*1.5708;return pow(abs(sin(q.x))*abs(sin(q.y)),.55)*.0028;}
 if(m==1||m==16){return (n3(vec3(p.x*150.,p.y*9.,p.z*150.))+.4*n3(vec3(p.x*260.,p.y*12.,p.z*260.)))*.0026;}
 if(m==9)return (n3(p*vec3(110.,60.,110.)))*.0045;
 if(m==3||m==18||m==4){vec2 q=uv*13.;q.x+=mod(floor(q.y),2.)*.5;vec2 f=fract(q)-.5;float a=atan(f.y,f.x),r=length(f);float fl=smoothstep(.02,-.02,r-.17-.11*cos(a*4.));fl=max(fl-smoothstep(.02,-.01,r-.06),smoothstep(.02,.0,abs(abs(f.x)+abs(f.y)-.48)-.012));mask=fl;return fl*.0006+sin(uv.x*1500.)*sin(uv.y*1500.)*.00008;}
 if(m==13)return n3(vec3(p.x*160.,p.y*5.,p.z*160.))*.0018;
 if(m==17)return fbm(p*38.)*.009;
 if(m==8)return n3(p*150.)*.0016;
 if(m==0)return n3(p*420.)*.00022;
 if(m==6)return n3(p*26.)*.0012;
 if(m==15)return n3(vec3(p.x*160.,p.y*50.,p.z*60.))*.0006;
 return 0.;}
void main(){float ed;if(cutout(vP,ed))discard;if(uMir>.5&&vW.y>0.)discard;
 vec3 N=normalize(vN),V=normalize(uCam-vW);if(uMir>.5)V=normalize(vec3(uCam.x,uCam.y,uCam.z)-vW);
 float mk;float h=H(vP,vBN,vM,mk);vec3 dx=dFdx(vW),dy=dFdy(vW);float px=length(dx)+length(dy);float amp=smoothstep(.014,.0025,px)*(uMir>.5?0.:1.);
 {vec3 r1=cross(dy,N),r2=cross(N,dx);float det=dot(dx,r1);vec3 g=sign(det)*(dFdx(h)*r1+dFdy(h)*r2);vec3 q=abs(det)*N-g*amp;if(dot(q,q)>1e-20)N=normalize(q);}
 vec4 P=uPal[vM];vec3 alb=P.rgb;float ro=P.a,met=0.;float ao=clamp(vA,.08,1.);
 if(vM==5||vM==6||vM==7||vM==14)met=1.;
 if(vM==5){alb*=.88+.24*n3(vP*60.);}
 if(vM==6){float w=n3(vP*14.);ro+=.12*(w-.5)+.06*n3(vP*90.);alb*=mix(.62,1.,smoothstep(.35,.95,ao));}
 if(vM==7){alb*=mix(1.,.45+h*260.,amp);}
 if(vM==1||vM==16){float s=n3(vec3(vP.x*110.,vP.y*7.,vP.z*110.));alb*=.62+.75*s;}
 if(vM==3||vM==4||vM==18){float s=smoothstep(.03,.008,px);alb=mix(alb,alb*(vM==4?.72:1.)+uPal[5].rgb*(vM==4?.30:.16),mk*s*.55);ro=mix(ro,.45,mk*s);}
 if(vM==9)alb*=.72+.5*n3(vP*vec3(90.,50.,90.));
 if(vM==13)alb*=.6+.7*n3(vec3(vP.x*120.,vP.y*4.,vP.z*120.));
 if(vM==17)alb*=.65+.6*fbm(vP*22.);
 if(vM==15)alb*=.86+.28*fbm(vP*7.);
 vec3 em=vec3(0);
 if(vM==0){vec3 q=vP;q.x=abs(q.x);vec3 c=uEye;float s=uEyeS;float ck=smoothstep(.030*s,.004*s,length((q-c-vec3(.012,-.036,.0)*s)*vec3(1.,1.15,.6)));float ns=smoothstep(.02*s,.0,length(vec2(vP.x,vP.y-c.y+.034*s)));alb*=mix(vec3(1),vec3(1.12,.74,.68),max(ck*.42,ns*.3));alb*=mix(vec3(1),vec3(.80,.62,.60),smoothstep(.024*s,.012*s,length(q.xy-c.xy))*.35);alb*=.95+.1*n3(vP*70.);}
 if(vM==2){vec3 q=vP;q.x=abs(q.x);vec3 d=normalize(q-uEye);d.x=(vP.x<0.?-d.x:d.x);float r=length(d.xy-vec2(0.,.02));alb=mix(vec3(.86,.83,.80),vec3(.8,.55,.5),smoothstep(.62,.95,r)*.6);float fi=smoothstep(.55,.51,r);vec3 ir=P.rgb*(.65+.9*n3(vec3(atan(d.y,d.x)*7.,r*8.,1.)))*(1.+.8*smoothstep(.2,.4,r));alb=mix(alb,ir,fi);alb=mix(alb,P.rgb*.18,smoothstep(.07,.0,abs(r-.53)));alb*=1.-.985*smoothstep(.26,.22,r);ro=.08;float cg=smoothstep(.11,.07,length(d.xy-vec2(.17,.21)));em+=vec3(1.3)*cg;ao=max(ao,.75);}
 if(vM==10){float f=pow(1.-max(dot(N,V),0.),2.);em+=P.rgb*(.25+uGlow*5.)+P.rgb*f*.6;ro=.06;}
 float sh=shadow(uMir>.5?vec3(vW.x,-vW.y,vW.z):vW,uMir>.5?vec3(vN.x,-vN.y,vN.z):normalize(vN));
 vec3 LN=uMir>.5?vec3(N.x,-N.y,N.z):N;vec3 LV=uMir>.5?normalize(vec3(V.x,-V.y,V.z)):V;
 vec3 c=pbr(alb,met,clamp(ro,.06,1.),LN,uMir>.5?reflect(-V,vec3(0,1,0))*vec3(-1,1,-1)*vec3(-1.,1.,-1.):LV,sh,ao);
 if(vM==0||vM==12){float w=dot(LN,SUN);c+=alb*vec3(.55,.16,.09)*(smoothstep(-.35,.25,w)-max(w,0.))*max(.3,sh)*.9;}
 if(vM==3||vM==4||vM==18||vM==9||vM==19)c+=alb*pow(1.-max(dot(N,V),0.),3.)*.35*ao;
 float rim=pow(1.-max(dot(N,V),0.),3.5);c+=vec3(.75,.85,1.)*rim*.20*ao;
 c+=em;c+=uTint*(.25+rim*1.6);c=mix(c,vec3(5.,1.15,.12),ed);
 o=vec4(tone(c),1.);}`;
const SH_FS = `in vec3 vW,vN,vP,vBN; in float vA; flat in int vM;${CUT}
void main(){float e;if(uDis>0.&&cutout(vP,e))discard;if(uFade<.3)discard;}`;

const ENV_VS = `layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; layout(location=2) in float aM; uniform mat4 uVP; uniform float uT; out vec3 vW,vN; flat out int vM;
void main(){vW=aP;vN=aN;vM=int(aM+.5);if(vM==3||vM==4){float k=max(0.,4.2-aP.y)*.1;float s=sin(uT*1.3+aP.y*1.5+aP.z*.8+aP.x)*k;vW.x+=s*.8;vW.z+=s*.8;}gl_Position=uVP*vec4(vW,1.);}`;
const ENV_FS = `in vec3 vW,vN; flat in int vM; out vec4 o; uniform vec3 uCam;${SHADOW}
void main(){vec3 N=normalize(vN),V=normalize(uCam-vW);vec3 a=vec3(.42,.37,.31);float ro=.85,met=0.,ao=1.;
 if(vM==0){vec2 q=vW.xz*.62;q.x+=.5*mod(floor(q.y),2.);vec2 f=abs(fract(q)-.5);float j=smoothstep(.47,.495,max(f.x,f.y));float t=h13(vec3(floor(q),3.));a=mix(vec3(.40,.35,.30),vec3(.52,.46,.38),t)*(.75+.5*fbm(vW*3.));a*=1.-.6*j;float d=max(abs(vW.x),abs(vW.z));ao=smoothstep(4.6,6.6,d)*.6+.4;float w=11.8-d;ao*=.55+.45*smoothstep(0.,1.4,abs(w));}
 else if(vM==1){vec2 u=abs(N.x)>.5?vW.zy:abs(N.y)>.5?vW.xz:vW.xy;vec2 q=u*vec2(1.25,2.5);q.x+=.5*mod(floor(q.y),2.);vec2 f=abs(fract(q)-.5);float j=max(smoothstep(.46,.5,f.x),smoothstep(.42,.5,f.y));float t=h13(vec3(floor(q),9.));a=mix(vec3(.44,.38,.33),vec3(.60,.52,.43),t)*(.7+.6*fbm(vW*2.6));a*=1.-.5*j;}
 else if(vM==2){a=vec3(.22,.12,.10)*(.7+.6*fbm(vW*vec3(9.,9.,9.)));ro=.28;}
 else if(vM==3||vM==4){a=vM==3?vec3(.80,.77,.68):vec3(.24,.03,.05);vec2 u=vec2(abs(N.x)>.5?vW.z:vW.x,vW.y);float e=vM==3?1.:0.;vec2 c=u-vec2(floor(u.x/3.2+.5)*3.2,3.);float d=abs(c.x)+abs(c.y)*.7;a=mix(a,vec3(.75,.52,.18),smoothstep(.02,.0,abs(d-.42)-.05));a=mix(a,vM==3?vec3(.08,.22,.48):vec3(.75,.52,.18),smoothstep(.02,0.,d-.2));a*=.8+.2*sin(c.x*9.+vW.y);ro=.8;}
 else if(vM==5){a=vec3(.83,.60,.25);met=1.;ro=.3;}
 if(!gl_FrontFacing)N=-N;float sh=vM==0||vM==2||vM==5?shadow(vW,N):1.;vec3 c=pbr(a,met,ro,N,V,sh,ao);
 float fg=smoothstep(14.,60.,length(vW.xz-uCam.xz));c=mix(c,vec3(.95,.82,.70),fg*.6);o=vec4(tone(c),1.);}`;
const BOARD_VS = `layout(location=0) in vec2 aP; uniform mat4 uVP; out vec3 vW; void main(){vW=vec3(aP.x,0.,aP.y);gl_Position=uVP*vec4(vW,1.);}`;
const BOARD_FS = `in vec3 vW; out vec4 o; uniform vec3 uCam; uniform float uHl[64]; uniform float uT,uRef; uniform sampler2D uTx;${SHADOW}
void main(){vec3 V=normalize(uCam-vW),N=vec3(0,1,0);vec2 q=vW.xz/${TILE}+4.;vec2 c=floor(q),f=fract(q);bool in8=q.x>0.&&q.y>0.&&q.x<8.&&q.y<8.;vec3 a;float ro=.13;vec3 em=vec3(0);
 if(in8){float d=mod(c.x+c.y,2.);float s=h13(vec3(c,1.))*20.;vec3 p=vW*1.4+s;float v=abs(fbm(p*1.2+fbm(p*2.4)*2.2)-.47);float vn=smoothstep(.06,.0,v);float cl=fbm(p*3.);
  a=d>.5?mix(vec3(.62,.54,.43)*(.80+.34*cl),vec3(.36,.26,.17),vn*.6):mix(vec3(.115,.085,.085)*(.6+cl),vec3(.55,.42,.30),vn*.5);
  float e=min(min(f.x,1.-f.x),min(f.y,1.-f.y));a*=.55+.45*smoothstep(.0,.012,e);
  int id=int(c.y)*8+int(7.-c.x);float h=uHl[id];float r=length(f-.5);float pu=.5+.5*sin(uT*3.5);
  if(h>.5&&h<1.5){em=vec3(.98,.70,.16)*(smoothstep(.10,.0,e)*1.1+.28);}
  else if(h>1.5&&h<2.5){float ring=smoothstep(.02,.0,abs(r-.20-.015*pu)-.018)+smoothstep(.13,.06,r)*.8;em=vec3(.16,.75,.90)*ring*1.25;}
  else if(h>2.5&&h<3.5){em=vec3(1.,.16,.10)*(smoothstep(.02,.0,abs(r-.43-.012*pu)-.028)*1.6+smoothstep(.5,.1,r)*.28);}
  else if(h>3.5&&h<4.5){em=vec3(.90,.70,.25)*(smoothstep(.055,.03,e)*.45+.10);}
  else if(h>4.5&&h<5.5){em=vec3(1.,.08,.05)*(.35+.45*pu)*smoothstep(.75,.2,r);}
  else if(h>5.5){em=vec3(1.)*(smoothstep(.07,.05,e)*smoothstep(.02,.03,e))*1.1;}
 }else{vec3 p=vW*2.;a=vec3(.20,.105,.085)*(.6+.8*fbm(p*vec3(3.)));ro=.2;vec2 b=abs(q-4.);float m=max(b.x,b.y);float g=smoothstep(.02,.008,abs(m-4.045))+smoothstep(.02,.008,abs(m-4.60));vec4 t=texture(uTx,vec2(1.-(q.x+.7)/9.4,(q.y+.7)/9.4));a=mix(a,vec3(.86,.64,.30),clamp(g+t.a,0.,1.));}
 float sh=shadow(vW,N);vec3 col=pbr(a,0.,.32,N,V,sh,1.);col-=env(reflect(-V,N),.32)*.02;col+=em;
 float fr=.05+.75*pow(1.-max(V.y,0.),4.);fr*=uRef;if(uRef<.01){col+=env(reflect(-V,N),.1)*.05;}
 o=vec4(tone(col),1.-clamp(fr*(1.-dot(em,vec3(.2))),0.,.7));}`;
const SKY_VS = `out vec2 vU; void main(){vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);vU=p;gl_Position=vec4(p,.99999,1.);}`;
const SKY_FS = `in vec2 vU; out vec4 o; uniform vec3 uR,uU,uF; uniform float uT;
float rg(float a,float s){vec3 p=vec3(cos(a),sin(a),s)*2.2;return n3(p*vec3(1.,1.,3.))*.6+n3(p*2.7)*.26+n3(p*6.1)*.11+n3(p*13.)*.05;}
void main(){vec3 d=normalize(uF+uR*vU.x+uU*vU.y);vec3 c=sky(d);float a=atan(d.x,d.z),y=d.y/max(length(d.xz),.001);
 vec2 q=d.xz/max(d.y+.12,.05);float cl=fbm(vec3(q*.9+uT*.006,uT*.004));c=mix(c,vec3(1.,.93,.86),smoothstep(.50,.78,cl)*.6*smoothstep(.02,.2,d.y));
 vec3 hz=vec3(.96,.83,.72);
 for(int i=0;i<4;i++){float f=float(i);float hh=-.02-f*.052+pow(rg(a*1.+f,3.+f*5.),1.6)*(.52-f*.09);float m=smoothstep(.003,-.003,y-hh);vec3 mc=mix(vec3(.36,.47,.62),vec3(.10,.17,.15),f/3.);float k=rg(a*1.+y*3.,9.+f);mc*=.8+.5*k;mc=mix(mc,vec3(.95,.93,.92),smoothstep(.10,.20,y+k*.10-.03)*smoothstep(2.,0.,f)*.8);float mist=smoothstep(hh-.0,hh-.24,y);mc=mix(mc,hz,.40-f*.11+mist*.42);c=mix(c,mc,m);}
 c=mix(c,hz*.93,smoothstep(-.02,-.22,y));o=vec4(tone(c),1.);}`;
const PT_VS = `layout(location=0) in vec4 aP; layout(location=1) in vec4 aC; uniform mat4 uVP; uniform float uH; out vec4 vC; void main(){gl_Position=uVP*vec4(aP.xyz,1.);gl_PointSize=clamp(aP.w*uH/gl_Position.w,1.,220.);vC=aC;}`;
const PT_FS = `in vec4 vC; out vec4 o; void main(){float r=length(gl_PointCoord-.5)*2.;float a=smoothstep(1.,0.,r);a*=a;vec3 c=vC.rgb*a*1.0+vec3(1.)*pow(a,5.)*step(vC.a,.01)*max(vC.r,max(vC.g,vC.b))*.8;o=vec4(c,vC.a*a);}`;

class Renderer {
  constructor(cv) {
    this.cv = cv; const gl = this.gl = cv.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' }); if (!gl) throw new Error('webgl2');
    this.P = {}; for (const [k, v, f] of [['fig', FIG_VS, FIG_FS], ['sh', FIG_VS, SH_FS], ['env', ENV_VS, ENV_FS], ['board', BOARD_VS, BOARD_FS], ['sky', SKY_VS, SKY_FS], ['pt', PT_VS, PT_FS]]) this.P[k] = this.prog(v, f);
    this.scale = 1; this.shadowSize = 0; this.quality(2); this.env(); this.board(); this.meshes = {}; this.parts = [];
    this.pb = gl.createBuffer(); this.pv = gl.createVertexArray(); gl.bindVertexArray(this.pv); gl.bindBuffer(gl.ARRAY_BUFFER, this.pb); gl.bufferData(gl.ARRAY_BUFFER, 700 * 32, gl.DYNAMIC_DRAW); for (let i = 0; i < 2; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 32, i * 16) } gl.bindVertexArray(null);
    this.pd = new Float32Array(700 * 8); this.nullVao = gl.createVertexArray();
  }
  prog(v, f) {
    const gl = this.gl, p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const o = gl.createShader(t); gl.shaderSource(o, COMMON + s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); gl.attachShader(p, o) }
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)); const u = {}; for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i).name.replace('[0]', ''); u[n] = gl.getUniformLocation(p, n) } return { p, u }
  }
  quality(q) { // 2 full, 1 no reflection, 0 also low-poly and small shadow map
    if (this.q === q) return; this.q = q; const gl = this.gl, s = q ? 2048 : 1024; if (s === this.shadowSize) return; this.shadowSize = s;
    if (this.sht) { gl.deleteTexture(this.sht); gl.deleteFramebuffer(this.shf) } this.sht = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.sht); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, s, s);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    this.shf = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, this.shf); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.sht, 0); gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  addMesh(kind, fig) {
    const gl = this.gl, bytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
    this.meshes[kind] = fig.lods.map(l => {
      const vao = gl.createVertexArray(); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, bytes(l.v), gl.STATIC_DRAW);
      gl.vertexAttribPointer(0, 4, gl.SHORT, false, 20, 0); gl.vertexAttribPointer(1, 3, gl.BYTE, true, 20, 8); gl.vertexAttribIPointer(2, 1, gl.UNSIGNED_BYTE, 20, 11); gl.vertexAttribIPointer(3, 4, gl.UNSIGNED_BYTE, 20, 12); gl.vertexAttribPointer(4, 4, gl.UNSIGNED_BYTE, true, 20, 16); for (let i = 0; i < 5; i++) gl.enableVertexAttribArray(i);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, bytes(l.i), gl.STATIC_DRAW); gl.bindVertexArray(null); return { vao, n: l.nt * 3 }
    })
  }
  env() {
    const v = [], quad = (a, b, c, d, n, m) => { for (const p of [a, b, c, a, c, d]) v.push(...p, ...n, m) };
    const box = (x, y, z, w, h, d, m) => { const X = [x - w / 2, x + w / 2], Y = [y, y + h], Z = [z - d / 2, z + d / 2]; quad([X[0], Y[1], Z[0]], [X[0], Y[1], Z[1]], [X[1], Y[1], Z[1]], [X[1], Y[1], Z[0]], [0, 1, 0], m); quad([X[0], Y[0], Z[1]], [X[1], Y[0], Z[1]], [X[1], Y[1], Z[1]], [X[0], Y[1], Z[1]], [0, 0, 1], m); quad([X[1], Y[0], Z[0]], [X[0], Y[0], Z[0]], [X[0], Y[1], Z[0]], [X[1], Y[1], Z[0]], [0, 0, -1], m); quad([X[1], Y[0], Z[1]], [X[1], Y[0], Z[0]], [X[1], Y[1], Z[0]], [X[1], Y[1], Z[1]], [1, 0, 0], m); quad([X[0], Y[0], Z[0]], [X[0], Y[0], Z[1]], [X[0], Y[1], Z[1]], [X[0], Y[1], Z[0]], [-1, 0, 0], m) };
    const g = -.42, R = 12; quad([-R, g, -R], [-R, g, R], [R, g, R], [R, g, -R], [0, 1, 0], 0);
    const B = 4.7 * TILE; for (const [x, z, w, d] of [[0, B - .03, 2 * B, .06], [0, -B + .03, 2 * B, .06], [B - .03, 0, .06, 2 * B - .12], [-B + .03, 0, .06, 2 * B - .12]]) box(x, g + .1, z, w, -g - .102, d, 2);
    for (const s of [1, -1]) { box(0, g, s * (B + .1), 2 * B + .4, .12, .2, 5); box(s * (B + .1), g, 0, .2, .12, 2 * B, 5) }
    for (const s of [1, -1]) for (const a of [0, 1]) { const W = (u, y, w, h, t, o = 0) => a ? box(s * (R + o), y, u, t, h, w, 1) : box(u, y, s * (R + o), w, h, t, 1); W(0, g - 3, 2 * R, 4.1, .7); W(0, g + 1.1, 2 * R, .14, .95); for (let i = -7; i <= 7; i++) W(i * 1.55, g + 1.24, .85, .72, .62) }
    for (const x of [1, -1]) for (const z of [1, -1]) { box(x * R, g - 3, z * R, 3.1, 7.2, 3.1, 1); box(x * R, g + 4.2, z * R, 3.5, .35, 3.5, 1); for (let i = -1; i <= 1; i++) for (const q of [1, -1]) { box(x * R + i * 1.3, g + 4.55, z * R + q * 1.5, .65, .7, .45, 1); if (i === 0) box(x * R + q * 1.5, g + 4.55, z * R, .45, .7, .65, 1) }
      const m = z < 0 ? 3 : 4, fx = x * (R - 1.6), fz = z * (R - 1.6); for (let i = 0; i < 8; i++) { const y0 = 4 - i * .32, y1 = y0 - .32, w = .62; quad([fx, y1, z * R - w], [fx, y1, z * R + w], [fx, y0, z * R + w], [fx, y0, z * R - w], [-x, 0, 0], m); quad([x * R - w, y1, fz], [x * R + w, y1, fz], [x * R + w, y0, fz], [x * R - w, y0, fz], [0, 0, -z], m) } }
    const gl = this.gl; this.ev = gl.createVertexArray(); this.en = v.length / 7; gl.bindVertexArray(this.ev); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 28, 0); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 28, 12); gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 28, 24); for (let i = 0; i < 3; i++) gl.enableVertexAttribArray(i); gl.bindVertexArray(null);
  }
  board() {
    const gl = this.gl, b = 4.7 * TILE; this.bv = gl.createVertexArray(); gl.bindVertexArray(this.bv); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-b, -b, b, -b, -b, b, b, b]), gl.STATIC_DRAW); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); gl.enableVertexAttribArray(0); gl.bindVertexArray(null);
    const c = document.createElement('canvas'); c.width = c.height = 1024; const x = c.getContext('2d'), u = 1024 / 9.4; x.fillStyle = '#fff'; x.font = '600 ' + u * .36 + 'px Georgia,serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    // texture v grows towards black; letters are upright for whoever sits at that edge
    const put = (t, px, py, r) => { x.save(); x.translate(px * u, py * u); x.rotate(r); x.scale(1, -1); x.fillText(t, 0, 0); x.restore() };
    for (let i = 0; i < 8; i++) { const p = i + 1.2; put('abcdefgh'[i], p, .37, 0); put('abcdefgh'[i], p, 9.03, Math.PI); put(String(i + 1), .37, p, 0); put(String(i + 1), 9.03, p, Math.PI) }
    this.tx = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.tx); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  }
  resize() { const d = Math.min(devicePixelRatio || 1, 2) * this.scale, w = Math.max(1, Math.round(this.cv.clientWidth * d)), h = Math.max(1, Math.round(this.cv.clientHeight * d)); if (this.cv.width !== w || this.cv.height !== h) { this.cv.width = w; this.cv.height = h } }
  figs(prog, list, lod, mir) {
    const gl = this.gl, u = prog.u; let last = null; if (u.uMir) gl.uniform1f(u.uMir, mir ? 1 : 0);
    for (const f of list) {
      if (f.fade <= .02) continue; const ms = this.meshes[f.kind], m = ms[Math.min(ms.length - 1, f.near && !mir ? 0 : lod)];
      gl.uniform4fv(u.uB, f.bones); gl.uniform1f(u.uFade, f.fade); gl.uniform1f(u.uDis, f.dis);
      if (u.uPal) { gl.uniform4fv(u.uPal, f.pal); gl.uniform3fv(u.uEye, f.eye); gl.uniform1f(u.uEyeS, f.eyeS); gl.uniform1f(u.uGlow, f.glow || 0); gl.uniform3fv(u.uTint, f.tint) }
      if (last !== m.vao) gl.bindVertexArray(last = m.vao); gl.drawElements(gl.TRIANGLES, m.n, gl.UNSIGNED_SHORT, 0)
    }
  }
  draw(s) { // s: {figs, cam:{eye,at,fov}, hl, t, parts}
    const gl = this.gl, P = this.P; this.resize(); const W = this.cv.width, H = this.cv.height, asp = W / H;
    const pr = M4.persp(s.cam.fov, asp, .12, 120), view = M4.look(s.cam.eye, s.cam.at, [0, 1, 0]), VP = this.VP = M4.mul(pr, view), sun = V3.norm([.62, .72, -.24]);
    const c = s.focus || [0, 0, 0], r = s.focus ? 3.4 : 7.4, SV = M4.mul(M4.ortho(-r, r, -r, r, 1, 40), M4.look(V3.add(c, V3.mul(sun, 18)), c, [0, 1, 0]));
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shf); gl.viewport(0, 0, this.shadowSize, this.shadowSize); gl.clear(gl.DEPTH_BUFFER_BIT); gl.useProgram(P.sh.p); gl.uniformMatrix4fv(P.sh.u.uVP, false, SV); this.figs(P.sh, s.figs, 1, false);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H); gl.clearColor(.78, .80, .82, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.sht); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.tx);
    const use = p => { gl.useProgram(p.p); const u = p.u; if (u.uVP) gl.uniformMatrix4fv(u.uVP, false, VP); if (u.uSVP) gl.uniformMatrix4fv(u.uSVP, false, SV); if (u.uSh) gl.uniform1i(u.uSh, 0); if (u.uShT) gl.uniform1f(u.uShT, 1 / this.shadowSize); if (u.uCam) gl.uniform3fv(u.uCam, s.cam.eye); if (u.uT) gl.uniform1f(u.uT, s.t) };
    const ref = this.q > 1; if (ref) { use(P.fig); this.figs(P.fig, s.figs, 1, true) }
    use(P.board); gl.uniform1f(P.board.u.uRef, ref ? 1 : 0); gl.uniform1i(P.board.u.uTx, 1); gl.uniform1fv(P.board.u.uHl, s.hl); if (ref) { gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA) } gl.bindVertexArray(this.bv); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.disable(gl.BLEND);
    use(P.env); gl.bindVertexArray(this.ev); gl.drawArrays(gl.TRIANGLES, 0, this.en);
    use(P.fig); this.figs(P.fig, s.figs, this.q > 0 && !s.low ? 0 : 1, false);
    const z = V3.norm(V3.sub(s.cam.at, s.cam.eye)), x = V3.norm(V3.cross(z, [0, 1, 0])), y = V3.cross(x, z), t = Math.tan(s.cam.fov / 2);
    use(P.sky); gl.uniform3fv(P.sky.u.uF, z); gl.uniform3fv(P.sky.u.uR, V3.mul(x, t * asp)); gl.uniform3fv(P.sky.u.uU, V3.mul(y, t)); gl.bindVertexArray(this.nullVao); gl.drawArrays(gl.TRIANGLES, 0, 3);
    const n = Math.min(s.parts.length, 700); if (n) { for (let i = 0; i < n; i++) { const p = s.parts[i], k = p.life / p.max, a = Math.min(1, k * 2.2), o = i * 8, D = this.pd; D[o] = p.x; D[o + 1] = p.y; D[o + 2] = p.z; D[o + 3] = p.size * (p.grow ? 1 + (1 - k) * p.grow : 1); D[o + 4] = p.r * a; D[o + 5] = p.g * a; D[o + 6] = p.b * a; D[o + 7] = p.smoke ? a * p.smoke : 0 }
      use(P.pt); gl.uniform1f(P.pt.u.uH, H / t / 2); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); gl.bindVertexArray(this.pv); gl.bindBuffer(gl.ARRAY_BUFFER, this.pb); gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.pd, 0, n * 8); gl.drawArrays(gl.POINTS, 0, n); gl.depthMask(true); gl.disable(gl.BLEND) }
    gl.bindVertexArray(null)
  }
}

// ---- palettes: [r,g,b (sRGB 0-255), roughness] per material slot
const lin = (r, g, b, a) => [Math.pow(r / 255, 2.2), Math.pow(g / 255, 2.2), Math.pow(b / 255, 2.2), a];
const SKINS = [[226, 176, 148], [198, 140, 106], [150, 98, 68], [236, 192, 168], [112, 72, 50]];
function palette(kind, side, i) {
  const w = side > 0, hair = { pawn: [[96, 62, 38], [40, 28, 22]][i % 2], knight: [70, 44, 28], bishop: [226, 222, 214], rook: [60, 40, 30], queen: w ? [214, 160, 82] : [34, 22, 22], king: w ? [120, 74, 42] : [62, 56, 56] }[kind];
  const sk = { pawn: SKINS[(i * 3 + (w ? 0 : 1)) % 5], knight: SKINS[(i + (w ? 1 : 0)) % 4], bishop: SKINS[w ? 0 : 1], rook: SKINS[1], queen: w ? SKINS[3] : [222, 170, 142], king: w ? SKINS[0] : SKINS[1] }[kind];
  const eye = kind === 'queen' ? (w ? [60, 130, 185] : [70, 150, 90]) : [[92, 62, 36], [72, 104, 128]][i % 2];
  const L = [[...sk, .52], [...hair, .42], [...eye, .1], w ? [232, 224, 206, .72] : [58, 26, 34, .7], w ? [38, 84, 150, .7] : [158, 26, 34, .68], w ? [244, 200, 112, .24] : [206, 132, 74, .28], w ? [218, 222, 228, .26] : [84, 84, 94, .3], w ? [186, 190, 196, .42] : [84, 82, 90, .45], w ? [122, 78, 48, .62] : [62, 40, 34, .6], w ? [244, 240, 232, .95] : [104, 92, 90, .95], w ? [30, 110, 230, .08] : [230, 24, 34, .08], [34, 22, 18, .5], kind === 'queen' ? (w ? [206, 92, 96, .34] : [172, 40, 54, .3]) : [178, 108, 92, .5], w ? [140, 96, 58, .6] : [74, 48, 38, .55], [232, 236, 242, .13], w ? [234, 228, 218, .6] : [38, 32, 34, .42], w ? [206, 184, 148, .6] : [22, 18, 20, .5], w ? [206, 196, 178, .9] : [92, 84, 86, .85], w ? [70, 112, 172, .75] : [122, 24, 34, .75], w ? [246, 242, 232, .8] : [92, 40, 48, .78]];
  return new Float32Array(L.flatMap(c => lin(...c)));
}
