/**
 * All HUD + Feel Tuner CSS, injected once as a <style> element.
 *
 * Design language: ink-black translucent plates with 1px light borders, jade/cyan qi,
 * gold highlights, vermilion danger. Everything that animates uses transform / opacity only.
 * The in-game HUD layer (.dv-hud) is laid out for 1280x720 and scaled with `zoom: var(--dv-k)`.
 */

/** Width of the Feel Tuner drawer in CSS px (also used to shift right-anchored HUD plates). */
import { GEAR_CSS } from './gearStyles';
import { WORKBENCH_CSS } from './Workbench';

export const TUNER_WIDTH = 380;

const CSS = /* css */ `
.dv-root{
  position:absolute;inset:0;overflow:hidden;pointer-events:none;
  --dv-k:1;
  --ink:rgba(10,12,18,.68);--ink-solid:#0c0e14;--line:rgba(255,255,255,.17);
  --txt:#f5f0e4;--dim:rgba(245,240,228,.64);
  --qi:#6ff2e0;--gold:#ffd36b;--verm:#d8432e;
  font-family:"Inter","Segoe UI","Helvetica Neue",Arial,system-ui,sans-serif;
  font-size:12px;line-height:1.25;color:var(--txt);
  font-variant-numeric:tabular-nums;
  -webkit-font-smoothing:antialiased;user-select:none;-webkit-user-select:none;
}
.dv-root *{box-sizing:border-box}
.dv-root svg{display:block;width:100%;height:100%}
.dv-hud{position:absolute;inset:0;zoom:var(--dv-k);text-shadow:0 1px 2px rgba(0,0,0,.85)}
.dv-plate{background:var(--ink);border:1px solid var(--line);border-radius:3px;box-shadow:0 2px 10px rgba(0,0,0,.28)}
.dv-key{color:var(--gold);font-weight:700}

/* ------------------------------------------------------------------ screen fx */
.dv-fx{position:absolute;inset:0;opacity:0;will-change:opacity}
.dv-fx-hurt{background:radial-gradient(ellipse at center,rgba(216,67,46,0) 46%,rgba(216,67,46,.42) 82%,rgba(150,20,10,.78) 100%)}
.dv-fx-low{background:radial-gradient(ellipse at center,rgba(216,67,46,0) 60%,rgba(190,30,16,.38) 100%);transition:opacity .4s}
.dv-fx-low.is-on{opacity:1;animation:dv-low 1.1s ease-in-out infinite}
@keyframes dv-low{0%,100%{opacity:.45}50%{opacity:1}}
.dv-fx-parry{box-shadow:inset 0 0 90px 22px rgba(255,211,107,.75),inset 0 0 0 2px rgba(255,236,170,.9)}
.dv-fx-speed{
  background:repeating-conic-gradient(from 0deg at 50% 50%,
    rgba(255,255,255,0) 0deg 2.6deg,rgba(255,255,255,.34) 2.9deg 3.1deg,rgba(255,255,255,0) 3.4deg 7.3deg,
    rgba(170,255,244,.26) 7.6deg 7.75deg,rgba(255,255,255,0) 8deg 11deg);
  -webkit-mask-image:radial-gradient(ellipse at center,transparent 44%,rgba(0,0,0,.55) 74%,#000 100%);
  mask-image:radial-gradient(ellipse at center,transparent 44%,rgba(0,0,0,.55) 74%,#000 100%);
  transform:scale(1.25);transition:opacity .28s ease-out,transform .28s ease-out;
}
.dv-fx-speed.is-on{opacity:.55;transform:scale(1);transition:opacity .07s linear,transform .2s ease-out}
.dv-fx-speed.is-on.is-boost{opacity:.42}

/* ------------------------------------------------------------------ crosshair */
.dv-xh{position:absolute;left:50%;top:50%;width:0;height:0;--g:5px;--c:rgba(255,255,255,.94)}
.dv-xh>*{position:absolute;left:0;top:0}
.dv-xh-dot{width:3px;height:3px;margin:-1.5px 0 0 -1.5px;border-radius:50%;background:var(--c);box-shadow:0 0 0 1px rgba(0,0,0,.6);transition:background-color .1s}
.dv-xh-t{background:var(--c);box-shadow:0 0 0 1px rgba(0,0,0,.5);transition:background-color .1s,transform .09s ease-out}
.dv-xh-t.t,.dv-xh-t.b{width:2px;height:6px;margin-left:-1px}
.dv-xh-t.l,.dv-xh-t.r{width:6px;height:2px;margin-top:-1px}
.dv-xh-t.t{transform:translateY(calc(-6px - var(--g)))}
.dv-xh-t.b{transform:translateY(var(--g))}
.dv-xh-t.l{transform:translateX(calc(-6px - var(--g)))}
.dv-xh-t.r{transform:translateX(var(--g))}
/* grapple-in-range: cyan + corner brackets */
.dv-xh-br{width:7px;height:7px;border:0 solid var(--qi);opacity:0;filter:drop-shadow(0 0 1px rgba(0,0,0,.9));transition:opacity .1s,transform .14s cubic-bezier(.2,.9,.3,1.3)}
.dv-xh-br.tl{border-width:2px 0 0 2px;transform:translate(-22px,-22px)}
.dv-xh-br.tr{border-width:2px 2px 0 0;transform:translate(15px,-22px)}
.dv-xh-br.bl{border-width:0 0 2px 2px;transform:translate(-22px,15px)}
.dv-xh-br.br{border-width:0 2px 2px 0;transform:translate(15px,15px)}
.dv-xh.is-grapple{--c:var(--qi)}
.dv-xh.is-grapple .dv-xh-br{opacity:1}
.dv-xh.is-grapple .dv-xh-br.tl{transform:translate(-17px,-17px)}
.dv-xh.is-grapple .dv-xh-br.tr{transform:translate(10px,-17px)}
.dv-xh.is-grapple .dv-xh-br.bl{transform:translate(-17px,10px)}
.dv-xh.is-grapple .dv-xh-br.br{transform:translate(10px,10px)}
/* hammer-in-range: gold + diamond + hammer glyph */
.dv-xh-dia{width:16px;height:16px;margin:-8px 0 0 -8px;border:2px solid var(--gold);opacity:0;transform:rotate(45deg) scale(1.5);filter:drop-shadow(0 0 1px rgba(0,0,0,.9));transition:opacity .1s,transform .14s cubic-bezier(.2,.9,.3,1.3)}
.dv-xh-ham{width:14px;height:14px;color:var(--gold);opacity:0;transform:translate(24px,-22px);filter:drop-shadow(0 1px 1px rgba(0,0,0,.9));transition:opacity .1s}
.dv-xh.is-hammer{--c:var(--gold)}
.dv-xh.is-hammer .dv-xh-dia{opacity:1;transform:rotate(45deg) scale(1)}
.dv-xh.is-hammer .dv-xh-ham{opacity:1}
/* hit marker X */
.dv-xh-hit{width:2px;height:8px;margin:-4px 0 0 -1px;background:#fff;box-shadow:0 0 0 1px rgba(216,67,46,.95),0 0 6px rgba(255,90,60,.9);opacity:0;transition:opacity .14s ease-out}
.dv-xh-hit.a{transform:translate(-9px,-9px) rotate(-45deg)}
.dv-xh-hit.b{transform:translate(9px,-9px) rotate(45deg)}
.dv-xh-hit.c{transform:translate(-9px,9px) rotate(45deg)}
.dv-xh-hit.d{transform:translate(9px,9px) rotate(-45deg)}
.dv-xh.is-hit .dv-xh-hit{opacity:1;transition:none}

/* ------------------------------------------------------------------ stamina pips + mode tag */
.dv-pips{position:absolute;left:50%;top:50%;transform:translate(-50%,27px);transition:opacity .45s}
.dv-pips.is-idle{opacity:.72}
.dv-pips-row{display:flex;gap:4px}
.dv-pip{position:relative;width:22px;height:7px;transform:skewX(-22deg);overflow:hidden;
  background:rgba(8,10,14,.62);border:1px solid rgba(255,255,255,.5);box-shadow:0 0 0 1px rgba(0,0,0,.62),0 1px 3px rgba(0,0,0,.45)}
.dv-pip>i{position:absolute;inset:0;transform-origin:0 50%;transform:scaleX(0);background:rgba(111,242,224,.62)}
.dv-pip.is-full{border-color:#fff}
.dv-pip.is-full>i{background:linear-gradient(180deg,#ffffff,#bffff3)}
.dv-pip.is-empty{border-color:rgba(255,255,255,.34);background:rgba(8,10,14,.4)}

.dv-mode{position:absolute;left:50%;top:50%;transform:translate(-50%,41px);display:flex;flex-direction:column;align-items:center;gap:1px;padding:2px 4px 3px;background:rgba(10,12,18,.58);border-radius:2px;
  opacity:0;transition:opacity .12s;--mc:var(--txt)}
.dv-mode.is-on{opacity:1}
.dv-mode-tag{font-size:9px;font-weight:800;letter-spacing:.2em;line-height:1.2;padding:0 1px 0 3px;color:var(--mc);white-space:nowrap}
.dv-mode-bar{width:100%;min-width:44px;height:2px;background:rgba(255,255,255,.16);display:none}
.dv-mode-bar>i{display:block;height:100%;background:var(--mc);transform-origin:50% 50%}
.dv-mode.has-bar .dv-mode-bar{display:block}

/* ------------------------------------------------------------------ vitals */
.dv-vitals{position:absolute;left:18px;bottom:16px;padding:8px 10px 8px 9px;display:grid;grid-template-columns:auto 210px 30px;column-gap:8px;row-gap:5px;align-items:center}
.dv-vitals label{font-size:9px;font-weight:800;letter-spacing:.14em;color:var(--dim)}
.dv-bar{position:relative;height:10px;background:rgba(0,0,0,.55);border:1px solid rgba(255,255,255,.22);overflow:hidden}
.dv-bar>i{position:absolute;inset:0;transform-origin:0 50%}
.dv-bar-chip{background:#fff;opacity:.9;transition:transform .55s cubic-bezier(.4,0,.2,1) .32s}
.dv-bar-fill{transition:transform .09s linear}
.dv-hp .dv-bar-fill{background:linear-gradient(90deg,#c8361f,#e8603a 55%,#f6a45c)}
.dv-hp::after{content:"";position:absolute;inset:0;background:repeating-linear-gradient(90deg,transparent 0 calc(25% - 1px),rgba(0,0,0,.5) calc(25% - 1px) 25%)}
.dv-hp.is-low .dv-bar-fill{animation:dv-lowbar .5s ease-in-out infinite alternate}
@keyframes dv-lowbar{to{filter:brightness(1.55)}}
.dv-qi{height:5px}
.dv-qi .dv-bar-fill{background:linear-gradient(90deg,#39c9c0,#6ff2e0)}
.dv-qi.is-shield{border-color:var(--gold)}
.dv-qi.is-shield .dv-bar-fill{background:linear-gradient(90deg,#e2b04a,#ffd36b)}
.dv-strain{height:5px}
.dv-strain .dv-bar-fill{background:linear-gradient(90deg,#c98a2c,#ffb24a 70%,#ff7a5a)}
.dv-strain.is-broken{border-color:#ff7a5a}
.dv-strain.is-broken .dv-bar-fill{background:#ff7a5a}
.dv-strain-part.is-off{display:none}
.dv-vital-num{font-size:13px;font-weight:700;text-align:right;line-height:1}
.dv-vital-num.qi{font-size:10px;color:var(--qi);font-weight:600}

/* ------------------------------------------------------------------ hotbar */
.dv-hotbar{position:absolute;left:50%;bottom:16px;transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;gap:7px}
.dv-hot-hint{font-size:11px;color:rgba(245,240,228,.8);white-space:nowrap;padding:2px 9px;background:rgba(10,12,18,.58);border-radius:2px}
.dv-hot-hint b{color:var(--gold);font-weight:700;margin-right:7px}
.dv-hot-row{display:flex;gap:5px}
.dv-hot-gap{width:9px}
.dv-skill{border-color:rgba(111,242,224,.45);color:var(--qi)}
.dv-skill .dv-slot-key{color:var(--qi)}
.dv-skill-glyph{position:absolute;left:0;right:0;top:9px;text-align:center;font-size:19px;font-weight:800;line-height:22px;text-shadow:0 0 8px rgba(111,242,224,.7)}
.dv-skill.is-locked{border-color:var(--line);color:rgba(245,240,228,.3)}
.dv-skill.is-locked .dv-slot-key{color:rgba(245,240,228,.3)}
.dv-skill.is-locked .dv-skill-glyph{text-shadow:none}
.dv-skill.is-cd .dv-skill-glyph{opacity:.5}
.dv-slot{position:relative;width:48px;height:48px;background:var(--ink);border:1px solid var(--line);border-radius:3px;color:rgba(245,240,228,.72);
  transition:transform .12s cubic-bezier(.2,.9,.3,1.4),border-color .12s,color .12s,background-color .12s;overflow:hidden}
.dv-slot-key{position:absolute;left:4px;top:2px;font-size:10px;font-weight:800;color:var(--dim)}
.dv-slot-ico{position:absolute;left:13px;top:8px;width:22px;height:22px;filter:drop-shadow(0 1px 1px rgba(0,0,0,.8))}
.dv-slot-name{position:absolute;left:0;right:0;bottom:3px;text-align:center;font-size:8px;font-weight:700;letter-spacing:.03em;white-space:nowrap;text-transform:uppercase}
.dv-slot-cd{position:absolute;inset:0;--cd:0;opacity:0;
  background:conic-gradient(from 0deg,rgba(0,0,0,0) calc((1 - var(--cd)) * 360deg),rgba(0,0,0,.72) 0)}
.dv-slot.is-cd .dv-slot-cd{opacity:1}
.dv-slot.is-cd .dv-slot-ico{opacity:.55}
.dv-slot.is-active{transform:translateY(-5px);border-color:var(--gold);color:var(--gold);background:rgba(28,22,10,.78);
  box-shadow:0 0 0 1px rgba(255,211,107,.35),0 6px 14px rgba(0,0,0,.4)}
.dv-slot.is-active .dv-slot-key{color:var(--gold)}

/* ------------------------------------------------------------------ speedometer */
.dv-speed{position:absolute;right:18px;bottom:16px;width:92px;padding:6px 9px 8px;text-align:right;transition:transform .22s cubic-bezier(.2,.8,.2,1)}
.dv-speed-num{font-size:20px;font-weight:700;line-height:1;letter-spacing:.01em}
.dv-speed-unit{font-size:9px;font-weight:700;letter-spacing:.14em;color:var(--dim);margin-left:4px}
.dv-speed-bar{margin-top:5px;height:3px;background:rgba(0,0,0,.55);overflow:hidden}
.dv-speed-bar>i{display:block;height:100%;transform-origin:0 50%;transform:scaleX(0);background:linear-gradient(90deg,var(--qi),var(--gold));transition:transform .1s linear}
.dv-root.is-tuner .dv-speed{transform:translate(calc(-${TUNER_WIDTH}px / var(--dv-k)),-96px)}

/* ------------------------------------------------------------------ repair plate + toasts (top centre) */
.dv-top{position:absolute;left:50%;top:120px;transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;gap:8px}
.dv-repair{min-width:236px;padding:7px 12px 8px;opacity:0;transform:translateY(-8px);transition:opacity .25s,transform .25s}
.dv-repair.is-on{opacity:1;transform:none}
.dv-repair-head{display:flex;align-items:center;gap:7px;font-size:12px;font-weight:700;white-space:nowrap}
.dv-repair-ico{width:14px;height:14px;color:var(--gold);flex:none}
.dv-repair-name{flex:1}
.dv-repair-pct{color:var(--gold);font-size:13px}
.dv-repair-bar{position:relative;height:4px;margin:6px 0 5px;background:rgba(0,0,0,.55);overflow:hidden}
.dv-repair-bar>i{position:absolute;inset:0;transform-origin:0 50%;background:linear-gradient(90deg,var(--verm),var(--gold));transition:transform .18s ease-out}
.dv-repair-hint{font-size:10px;color:var(--dim);text-align:center}
.dv-toasts{display:flex;flex-direction:column;align-items:center;gap:5px}
.dv-toast{--c:var(--txt);padding:5px 20px 5px 22px;font-size:14px;font-weight:800;letter-spacing:.2em;text-transform:uppercase;white-space:normal;color:var(--c);
  max-width:640px;box-sizing:border-box;text-align:center;text-wrap:balance;
  background:rgba(10,12,18,.74);border-left:2px solid var(--c);border-right:2px solid var(--c);
  box-shadow:inset 0 1px 0 rgba(255,255,255,.14),inset 0 -1px 0 rgba(255,255,255,.14),0 2px 10px rgba(0,0,0,.28);
  animation:dv-toast 1.6s cubic-bezier(.2,.8,.2,1) forwards}
@keyframes dv-toast{0%{opacity:0;transform:translateY(-10px) scale(.94)}9%{opacity:1;transform:none}80%{opacity:1;transform:none}100%{opacity:0;transform:translateY(-7px)}}

/* ------------------------------------------------------------------ controls hint (top right) */
.dv-hint{position:absolute;right:12px;top:10px;padding:5px 9px 6px;text-align:right;font-size:11px;background:rgba(10,12,18,.56);border-radius:3px;transition:opacity .18s}
.dv-hint-row{display:flex;justify-content:flex-end;align-items:center;gap:4px;white-space:nowrap}
.dv-hint-sep{color:rgba(245,240,228,.4)}
.dv-hint-dn{width:14px;height:14px;margin-left:6px;color:var(--gold)}
.dv-hint-dn.is-night{color:#b9cdfd}
.dv-hint-fps{min-width:44px;font-size:10px;font-weight:700;color:var(--dim)}
.dv-hint-fps.is-bad{color:#ff8a70}
.dv-hint-moves{margin-top:3px;font-size:10px;color:rgba(245,240,228,.9);white-space:nowrap}
.dv-root.is-tuner .dv-hint{opacity:0}

/* ------------------------------------------------------------------ floating damage numbers */
.dv-dmg-layer{position:absolute;inset:0}
.dv-dmg{position:absolute;left:0;top:0;visibility:hidden;will-change:transform,opacity;white-space:nowrap;
  font-size:calc(19px * var(--dv-k));font-weight:900;line-height:1;letter-spacing:.01em;color:#fff;
  -webkit-text-stroke:3.5px #0a0c12;paint-order:stroke fill;text-shadow:0 2px 0 rgba(0,0,0,.5)}
.dv-dmg.is-crit{font-size:calc(29px * var(--dv-k));color:var(--gold);-webkit-text-stroke-width:4.5px}

/* ------------------------------------------------------------------ click-to-play overlay */
.dv-overlay{position:absolute;inset:0;display:none;align-items:center;justify-content:center;pointer-events:auto;cursor:pointer;
  background:radial-gradient(ellipse at center,rgba(8,10,15,.7),rgba(4,5,8,.88));
  -webkit-backdrop-filter:blur(3px);backdrop-filter:blur(3px)}
.dv-overlay.is-on{display:flex}
.dv-ov-card{width:min(760px,calc(100% - 48px));max-height:calc(100% - 32px);overflow:hidden;text-align:center;font-size:clamp(12px,1.75vh,15px)}
.dv-ov-kicker{font-size:.78em;font-weight:700;letter-spacing:.42em;color:var(--verm);text-transform:uppercase;margin-right:-.42em}
.dv-ov-title{margin:.3em 0 .1em;font-size:2.5em;font-weight:800;letter-spacing:.02em;line-height:1.1;color:var(--txt)}
.dv-ov-title span{color:var(--gold)}
.dv-ov-sub{font-size:1em;letter-spacing:.24em;text-transform:uppercase;color:var(--qi);margin-right:-.24em}
.dv-ov-rule{height:1px;margin:1.3em auto 1.2em;width:72%;background:linear-gradient(90deg,transparent,rgba(255,211,107,.7),transparent)}
.dv-ov-cols{display:grid;grid-template-columns:1fr 1fr;gap:0 2.6em;text-align:left}
.dv-ov-cols h3{margin:0 0 .55em;font-size:.76em;font-weight:800;letter-spacing:.24em;text-transform:uppercase;color:var(--gold)}
.dv-ov-cols dl{margin:0;display:grid;grid-template-columns:auto 1fr;gap:.42em .9em;align-items:baseline}
.dv-ov-cols dt{justify-self:stretch;min-width:3.2em;padding:.12em .5em;text-align:center;font-size:.86em;font-weight:700;color:var(--txt);
  background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.24);border-radius:3px;white-space:nowrap}
.dv-ov-cols dd{margin:0;color:rgba(245,240,228,.86);line-height:1.3}
.dv-ov-cols dd em{font-style:normal;color:var(--dim)}
.dv-ov-go{display:inline-block;margin-top:1.5em;padding:.6em 2.2em;font-size:1.05em;font-weight:800;letter-spacing:.3em;text-transform:uppercase;
  color:var(--ink-solid);background:var(--gold);border-radius:2px;animation:dv-go 1.5s ease-in-out infinite}
@keyframes dv-go{0%,100%{box-shadow:0 0 0 0 rgba(255,211,107,.55)}50%{box-shadow:0 0 0 9px rgba(255,211,107,0)}}
.dv-ov-foot{margin-top:.9em;font-size:.82em;color:var(--dim)}

/* ------------------------------------------------------------------ Feel Tuner drawer */
.dv-tuner{position:absolute;top:0;right:0;bottom:0;width:${TUNER_WIDTH}px;max-width:100%;display:flex;flex-direction:column;pointer-events:auto;
  background:rgba(9,11,16,.9);border-left:1px solid rgba(255,211,107,.38);box-shadow:-12px 0 36px rgba(0,0,0,.45);
  -webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px);
  transform:translateX(104%);visibility:hidden;transition:transform .2s cubic-bezier(.2,.8,.2,1),visibility 0s linear .2s;
  font-size:12px;user-select:none}
.dv-tuner.is-open{transform:none;visibility:visible;transition:transform .2s cubic-bezier(.2,.8,.2,1),visibility 0s}
.dv-tn-head{flex:none;display:flex;align-items:center;gap:10px;padding:13px 12px 11px 16px;border-bottom:1px solid rgba(255,255,255,.1)}
.dv-tn-titles{flex:1;min-width:0}
.dv-tn-title{font-size:18px;font-weight:800;letter-spacing:.04em;line-height:1.1}
.dv-tn-title small{margin-left:8px;font-size:10px;font-weight:700;letter-spacing:.2em;color:var(--verm);text-transform:uppercase}
.dv-tn-sub{margin-top:3px;font-size:10.5px;color:var(--dim)}
.dv-tn-sub b{color:var(--gold);font-weight:700}
.dv-tn-fps{font-size:10px;font-weight:700;color:var(--dim);white-space:nowrap}
.dv-tn-x{flex:none;width:26px;height:26px;padding:6px;color:var(--dim);background:transparent;border:1px solid rgba(255,255,255,.16);border-radius:3px;cursor:pointer}
.dv-tn-x:hover{color:var(--txt);border-color:rgba(255,255,255,.4)}
.dv-tn-body{flex:1;min-height:0;overflow-y:auto;padding:2px 16px 14px;scrollbar-width:thin;scrollbar-color:rgba(255,255,255,.25) transparent}
.dv-tn-group{margin:13px 0 5px;display:flex;align-items:center;gap:9px;font-size:10px;font-weight:800;letter-spacing:.22em;text-transform:uppercase;color:var(--qi)}
.dv-tn-group::after{content:"";flex:1;height:1px;background:linear-gradient(90deg,rgba(111,242,224,.35),transparent)}
.dv-tr{padding:5px 0 3px}
.dv-tr-head{display:flex;align-items:center;gap:6px;height:22px}
.dv-tr-label{flex:1;min-width:0;font-size:12px;color:rgba(245,240,228,.9);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dv-tr-reset{flex:none;width:20px;height:20px;padding:3px;color:var(--gold);background:transparent;border:1px solid rgba(255,211,107,.45);border-radius:3px;cursor:pointer;visibility:hidden}
.dv-tr-reset:hover{background:rgba(255,211,107,.16)}
.dv-tr-num{flex:none;width:64px;height:22px;padding:0 6px;text-align:right;font:inherit;font-size:12px;font-weight:700;font-variant-numeric:tabular-nums;
  color:var(--txt);background:rgba(0,0,0,.42);border:1px solid rgba(255,255,255,.18);border-radius:3px;outline:none;user-select:text;-moz-appearance:textfield;appearance:textfield}
.dv-tr-num::-webkit-outer-spin-button,.dv-tr-num::-webkit-inner-spin-button{-webkit-appearance:none;margin:0}
.dv-tr-num:focus{border-color:var(--qi)}
.dv-tr-slider{position:relative;height:18px;--p:0}
.dv-tr-range{-webkit-appearance:none;appearance:none;display:block;width:100%;height:18px;margin:0;padding:0;background:transparent;cursor:pointer;outline:none;--fill:var(--qi)}
.dv-tr-range::-webkit-slider-runnable-track{height:4px;border-radius:2px;
  background:linear-gradient(90deg,var(--fill) 0,var(--fill) calc(7px + (100% - 14px) * var(--p)),rgba(255,255,255,.16) calc(7px + (100% - 14px) * var(--p)))}
.dv-tr-range::-moz-range-track{height:4px;border-radius:2px;background:rgba(255,255,255,.16)}
.dv-tr-range::-moz-range-progress{height:4px;border-radius:2px;background:var(--fill)}
.dv-tr-range::-webkit-slider-thumb{-webkit-appearance:none;width:14px;height:14px;margin-top:-5px;border-radius:50%;background:#f5f0e4;border:2px solid var(--ink-solid);box-shadow:0 0 0 1px var(--fill)}
.dv-tr-range::-moz-range-thumb{width:10px;height:10px;border-radius:50%;background:#f5f0e4;border:2px solid var(--ink-solid);box-shadow:0 0 0 1px var(--fill)}
.dv-tr-range:focus-visible::-webkit-slider-thumb{box-shadow:0 0 0 2px var(--fill)}
.dv-tr-def{position:absolute;top:13px;width:1px;height:4px;margin-left:-.5px;background:rgba(255,255,255,.5);left:calc(7px + (100% - 14px) * var(--d));pointer-events:none}
.dv-tr.is-changed .dv-tr-label{color:var(--gold)}
.dv-tr.is-toggle .dv-tr-num,.dv-tr.is-toggle .dv-tr-slider{display:none}
.dv-tr-switch{width:52px;height:20px;font:inherit;font-size:10px;font-weight:800;letter-spacing:.1em;color:var(--dim);background:rgba(245,240,228,.06);border:1px solid var(--line);border-radius:10px;cursor:pointer}
.dv-tr-switch.is-on{color:#0a0c12;background:var(--qi);border-color:var(--qi)}
.dv-tn-raid{display:block;width:100%;margin:7px 0 4px;color:#ffb39c;background:rgba(255,106,74,.12);border:1px solid rgba(255,138,115,.5)}
.dv-tn-raid:hover{background:rgba(255,106,74,.24)}
.dv-tr.is-changed .dv-tr-num{color:var(--gold);border-color:rgba(255,211,107,.55)}
.dv-tr.is-changed .dv-tr-range{--fill:var(--gold)}
.dv-tr.is-changed .dv-tr-reset{visibility:visible}
.dv-tn-foot{flex:none;padding:10px 16px 12px;border-top:1px solid rgba(255,255,255,.1);background:rgba(6,7,11,.6)}
.dv-tn-btns{display:flex;gap:8px}
.dv-tn-btn{height:32px;padding:0 12px;font:inherit;font-size:12px;font-weight:800;letter-spacing:.06em;border-radius:3px;cursor:pointer;white-space:nowrap}
.dv-tn-copy{flex:1;color:var(--ink-solid);background:var(--gold);border:1px solid var(--gold)}
.dv-tn-copy:hover{background:#ffe08f}
.dv-tn-copy.is-done{background:var(--qi);border-color:var(--qi)}
.dv-tn-resetall{color:var(--txt);background:transparent;border:1px solid rgba(255,255,255,.28)}
.dv-tn-resetall:hover{border-color:var(--verm);color:#ff9d88}
.dv-tn-json{display:block;width:100%;height:72px;margin-top:8px;padding:6px 8px;resize:none;outline:none;user-select:text;
  font:10.5px/1.35 ui-monospace,"SF Mono",Menlo,Consolas,monospace;color:rgba(200,255,246,.86);background:rgba(0,0,0,.45);border:1px solid rgba(255,255,255,.14);border-radius:3px;
  scrollbar-width:thin;scrollbar-color:rgba(255,255,255,.25) transparent}
.dv-tn-json:focus{border-color:var(--qi)}

/* ------------------------------------------------------------------ village: plate, prompt, job tracker */
.dv-vil{position:absolute;left:14px;top:12px;width:232px;padding:7px 10px 7px;background:rgba(10,12,18,.96)}
.dv-vil-head{display:flex;align-items:baseline;gap:8px}
.dv-vil-day{font-size:10px;font-weight:800;letter-spacing:.14em;color:var(--dim)}
.dv-vil-clock{font-size:19px;font-weight:800;letter-spacing:.02em}
.dv-vil-speed{margin-left:auto;font-size:11px;font-weight:800;color:var(--qi)}
.dv-vil-purse{display:flex;align-items:center;gap:5px;margin-top:2px}
.dv-coin{display:inline-block;width:11px;height:11px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#fff1b8,var(--gold) 55%,#b77f1c);box-shadow:0 0 0 1px rgba(0,0,0,.55)}
.dv-vil-purse b{font-size:14px;color:var(--gold)}
.dv-vil-unit{font-size:10px;color:var(--dim)}
.dv-vil-owed{font-size:10px;color:var(--qi)}
.dv-vil-alarm{margin-left:auto;font-size:9px;font-weight:800;letter-spacing:.1em;color:var(--gold)}
.dv-vil-alarm.is-hostile{color:#ff8a73}
.dv-vil-xp{display:flex;align-items:center;gap:7px;margin-top:5px;font-size:9px;font-weight:800;letter-spacing:.08em;color:var(--qi);white-space:nowrap}
.dv-vil-xpbar{flex:1;height:3px;background:rgba(111,242,224,.18);border-radius:2px;overflow:hidden}
.dv-vil-xpbar i{display:block;height:100%;width:0;background:var(--qi)}
.dv-vil-gear{margin-top:3px;font-size:10px;color:rgba(245,240,228,.82);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dv-vil-title{margin-top:7px;padding-top:6px;border-top:1px solid var(--line);font-size:9px;font-weight:800;letter-spacing:.16em;color:var(--dim)}
.dv-vil-want{margin-top:3px;padding-left:9px;position:relative;font-size:11.5px;line-height:1.3}
.dv-vil-want::before{content:"";position:absolute;left:0;top:5px;width:4px;height:4px;border-radius:50%;background:var(--dim)}
.dv-vil-want.s2::before{background:var(--gold)}
.dv-vil-want.s3{color:#ffb4a3}.dv-vil-want.s3::before{background:var(--verm)}
.dv-vil-want.is-none{color:var(--dim);padding-left:0}.dv-vil-want.is-none::before{display:none}
.dv-vil-keys{margin-top:7px;font-size:10px;color:var(--dim);white-space:nowrap}
.dv-vil-skipnote{display:none;color:#ffb4a3}
.dv-vil-keys.is-alert>span:first-child{display:none}
.dv-vil-keys.is-alert>.dv-vil-skipnote{display:inline}

.dv-job{position:absolute;left:14px;top:196px;width:232px;padding:7px 10px 8px;border-left:2px solid var(--gold);opacity:0;transition:opacity .18s}
.dv-job.is-on{opacity:1}
.dv-job-cap{font-size:9px;font-weight:800;letter-spacing:.16em;color:var(--gold)}
.dv-job-title{font-size:14px;font-weight:800;margin:1px 0 3px}
.dv-job-lines{font-size:11.5px;line-height:1.4;color:var(--txt)}
.dv-job-lines>div+div{color:var(--dim)}

.dv-prompt{position:absolute;left:50%;top:50%;transform:translate(-50%,120px);display:flex;flex-direction:column;align-items:center;gap:4px;opacity:0;transition:opacity .12s}
.dv-prompt.is-on{opacity:1}
.dv-prompt-line{display:flex;align-items:center;gap:8px;padding:5px 11px 5px 6px;font-size:13px;font-weight:700}
.dv-prompt-key{min-width:20px;height:20px;padding:0 5px;display:flex;align-items:center;justify-content:center;border-radius:3px;background:var(--gold);color:#17130a;font-weight:900;text-shadow:none}
.dv-prompt-detail{padding:2px 9px 3px;font-size:11px;color:#d9d3c5;max-width:360px;text-align:center;background:rgba(10,12,18,.62);border-radius:3px}

/* ------------------------------------------------------------------ village: job board */
.dv-board{position:absolute;inset:0;display:none;align-items:center;justify-content:center;background:radial-gradient(ellipse at center,rgba(6,8,12,.34),rgba(6,8,12,.62))}
.dv-board.is-on{display:flex}
.dv-board-panel{width:520px;padding:16px 18px 13px;background:rgba(12,14,20,.985);border-top:2px solid var(--gold)}
.dv-board-title{font-size:18px;font-weight:800;letter-spacing:.02em}
.dv-board-sub{margin-top:3px;font-size:12px;color:var(--dim);line-height:1.4}
.dv-board-list{margin-top:11px;display:flex;flex-direction:column;gap:5px}
.dv-board-row{display:flex;align-items:center;gap:11px;padding:7px 10px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.1);border-radius:3px}
.dv-board-row.is-active{border-color:var(--gold);background:rgba(255,211,107,.1)}
.dv-board-key{width:24px;height:24px;flex:none;display:flex;align-items:center;justify-content:center;border-radius:3px;background:var(--gold);color:#17130a;font-size:13px;font-weight:900;text-shadow:none}
.dv-board-mid{flex:1;min-width:0}
.dv-board-name{font-size:14px;font-weight:800;display:flex;align-items:center;gap:7px}
.dv-board-tag{padding:1px 5px;border-radius:2px;font-size:8.5px;font-weight:800;letter-spacing:.1em;background:rgba(255,211,107,.2);color:var(--gold)}
.dv-board-tag.is-wanted{background:rgba(216,67,46,.28);color:#ffb4a3}
.dv-board-tag.is-locked{background:rgba(255,255,255,.1);color:var(--dim)}
.dv-board-detail{margin-top:1px;font-size:11.5px;color:var(--dim)}
.dv-board-pay{flex:none;font-size:12px;font-weight:700;color:var(--gold);text-align:right;white-space:nowrap}
.dv-board-foot{margin-top:11px;font-size:11px;color:var(--dim)}

/* ------------------------------------------------------------------ village: ledger */
.dv-ledger{position:absolute;left:14px;top:12px;display:none}
.dv-ledger.is-on{display:block}
.dv-ledger-panel{width:min(1220px,calc(100vw - 28px));box-sizing:border-box;padding:11px 14px 12px;background:rgba(10,12,18,.9);border-top:2px solid var(--qi)}
.dv-ledger-head{display:flex;align-items:baseline;gap:12px;padding-bottom:7px;border-bottom:1px solid var(--line)}
.dv-ledger-title{font-size:15px;font-weight:800;letter-spacing:.12em}
.dv-ledger-when{font-size:13px;font-weight:700;color:var(--gold)}
.dv-ledger-ok{font-size:10.5px;font-weight:700;color:var(--qi)}
.dv-ledger-ok.is-bad{color:#ff8a73}
.dv-ledger-close{margin-left:auto;font-size:11px;color:var(--dim)}
.dv-ledger-cols{display:flex;gap:16px}
.dv-ledger-col{width:300px;flex:none;overflow:hidden}
.dv-ledger-col.is-wide{flex:1;width:auto;min-width:0;overflow:hidden}
.dv-ledger-cap{margin:9px 0 4px;font-size:9px;font-weight:800;letter-spacing:.16em;color:var(--dim)}
.dv-ledger-table{width:100%;border-collapse:collapse;font-size:11.5px}
.dv-ledger-table th{padding:1px 4px 3px;text-align:right;font-size:9px;font-weight:700;letter-spacing:.04em;color:var(--dim);white-space:nowrap}
.dv-ledger-table th:first-child{text-align:left}
.dv-ledger-table td{padding:2px 4px;text-align:right;border-top:1px solid rgba(255,255,255,.07);white-space:nowrap}
.dv-ledger-table td.is-name{text-align:left;font-weight:700}
.dv-ledger-table td.is-low{color:#ff8a73;font-weight:800}
.dv-ledger-table td.is-plus{color:#9be7a8}
.dv-ledger-table td.is-minus{color:#f0b6a6}
.dv-ledger-table td.is-gold{color:var(--gold)}
.dv-ledger-table.is-people th,.dv-ledger-table.is-people td{text-align:left}
.dv-ledger-table.is-people td.is-gold,.dv-ledger-table.is-people th:last-child{text-align:right}
.dv-ledger-table td.is-role{color:var(--dim)}
.dv-ledger-table td.is-doing{max-width:300px;overflow:hidden;text-overflow:ellipsis}
.dv-ledger-table td.is-where{max-width:170px;overflow:hidden;text-overflow:ellipsis;color:var(--dim)}
.dv-ledger-table td.is-carry{color:var(--dim)}
.dv-ledger-flag{margin-left:5px;padding:0 4px;border-radius:2px;font-size:8.5px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;background:rgba(216,67,46,.3);color:#ffb4a3}
.dv-ledger-fed{display:block;width:44px;height:5px;border-radius:2px;background:rgba(255,255,255,.14);position:relative;overflow:hidden;--f:1}
.dv-ledger-fed::after{content:"";position:absolute;inset:0;transform-origin:0 50%;transform:scaleX(var(--f));background:#9be7a8}
.dv-ledger-fed.is-low::after{background:var(--verm)}
.dv-ledger-coin{display:flex;justify-content:space-between;gap:12px;padding:2px 4px;font-size:11.5px;border-top:1px solid rgba(255,255,255,.07)}
.dv-ledger-coin b{color:var(--gold);text-align:right}
.dv-ledger-coin.is-you span{color:var(--qi)}
.dv-ledger-coin.is-total{font-weight:800;border-top:1px solid var(--line)}
.dv-ledger-coin.is-bad b{color:#ff8a73}
.dv-ledger-wants>div,.dv-ledger-jobs>div{padding:2px 4px;font-size:11.5px;line-height:1.3;border-top:1px solid rgba(255,255,255,.07)}
.dv-ledger-wants>.s3{color:#ffb4a3}.dv-ledger-wants>.s2{color:#ffe2a0}
.dv-ledger .is-none{color:var(--dim)}
.dv-root.is-ledger .dv-vil,.dv-root.is-ledger .dv-job,.dv-root.is-ledger .dv-hint,.dv-root.is-ledger .dv-perf,.dv-root.is-ledger .dv-xh,.dv-root.is-ledger .dv-pips{opacity:0}
.dv-ledger-panel{background:rgba(10,12,18,.985)}

/* ------------------------------------------------------------------ society: bubbles, law, talk, chronicle, desk */
.dv-lock{position:absolute;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none}
.dv-lock-ring{position:absolute;left:-26px;top:-26px;width:52px;height:52px;box-sizing:border-box;border:2px solid #ffd76a;border-radius:50%;box-shadow:0 0 10px rgba(255,200,80,.55),inset 0 0 8px rgba(255,200,80,.35);animation:dv-lock-turn 2.4s linear infinite;border-left-color:transparent;border-right-color:transparent}
.dv-lock-ring::after{content:'';position:absolute;left:50%;top:50%;width:6px;height:6px;margin:-3px 0 0 -3px;border-radius:50%;background:#fff3c4;box-shadow:0 0 6px #ffd76a}
@keyframes dv-lock-turn{to{transform:rotate(360deg)}}
.dv-lock.is-edge .dv-lock-plate{display:none}
.dv-counter{position:absolute;left:50%;top:50%;transform:translate(-50%,34px);font:800 20px/1 var(--dv-font,system-ui,sans-serif);letter-spacing:.08em;color:#d9ffe9;text-shadow:0 0 10px rgba(120,255,190,.85),0 2px 0 rgba(0,0,0,.7);white-space:nowrap;pointer-events:none;opacity:0}
.dv-counter.is-on{animation:dv-counter-pop 1.4s ease-out forwards}
.dv-counter.is-read{color:#ff8a7a;text-shadow:0 0 10px rgba(255,90,74,.8),0 2px 0 rgba(0,0,0,.7)}
@keyframes dv-counter-pop{0%{opacity:0;transform:translate(-50%,34px) scale(1.7)}12%{opacity:1;transform:translate(-50%,34px) scale(1)}75%{opacity:1}100%{opacity:0;transform:translate(-50%,26px) scale(1)}}
.dv-lock.is-edge .dv-lock-ring{border-style:dashed;opacity:.85}
.dv-lock-plate{position:absolute;left:-48px;bottom:36px;width:96px;display:flex;flex-direction:column;align-items:stretch;gap:2px}
.dv-lock-plate b{font:700 10px/1.1 var(--dv-font,system-ui);letter-spacing:.08em;text-transform:uppercase;text-align:center;color:#fff3c4;text-shadow:0 1px 2px #000,0 0 4px #000;white-space:nowrap}
.dv-lock-bar{display:block;height:4px;border-radius:2px;background:rgba(10,8,6,.7);border:1px solid rgba(255,255,255,.18);overflow:hidden}
.dv-lock-bar u{display:block;height:100%;text-decoration:none}
.dv-lock-bar.is-hp u{background:linear-gradient(90deg,#d8452f,#ff7a5a)}
.dv-lock-bar.is-strain{height:3px}
.dv-lock-bar.is-strain u{background:linear-gradient(90deg,#c98a2c,#ffb24a)}
.dv-bubbles{position:absolute;inset:0;pointer-events:none;transition:opacity .12s}
body.is-talking .dv-bubbles{opacity:0}
.dv-bubble{position:absolute;left:0;top:0;visibility:hidden;max-width:250px;padding:5px 9px 6px;border-radius:9px;background:rgba(250,246,236,.95);color:#1b1710;
  font-size:12.5px;line-height:1.25;font-weight:600;text-align:center;text-shadow:none;box-shadow:0 2px 8px rgba(0,0,0,.4);transform-origin:50% 100%;will-change:transform}
.dv-bubble::after{content:"";position:absolute;left:50%;bottom:-6px;margin-left:-6px;border:6px solid transparent;border-bottom:0;border-top-color:rgba(250,246,236,.95)}
.dv-bubble b{display:block;font-size:9px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:#8a6a1c}
.dv-bubble.is-bad{background:rgba(255,232,224,.96)}.dv-bubble.is-bad::after{border-top-color:rgba(255,232,224,.96)}.dv-bubble.is-bad b{color:#a3301f}
.dv-bubble.is-good{background:rgba(232,250,236,.96)}.dv-bubble.is-good::after{border-top-color:rgba(232,250,236,.96)}.dv-bubble.is-good b{color:#24703a}
.dv-keycap{display:inline-flex;align-items:center;justify-content:center;min-width:17px;height:17px;padding:0 4px;margin:0 4px 0 1px;border-radius:3px;background:var(--gold);color:#17130a;font-size:10.5px;font-weight:900;text-shadow:none;vertical-align:middle}
.dv-law{position:absolute;right:14px;top:78px;width:290px;display:none;padding:8px 11px 9px;background:rgba(10,12,18,.94);border-left:3px solid var(--gold)}
.dv-law.is-on{display:block}
.dv-law.is-bad{border-left-color:var(--verm)}.dv-law.is-good{border-left-color:#9be7a8}
.dv-law-title{font-size:13px;font-weight:800;letter-spacing:.12em}
.dv-law.is-bad .dv-law-title{color:#ff8a73}
.dv-law-lines>div{margin-top:4px;font-size:11.5px;line-height:1.35;color:#e6e0d2}
.dv-root.is-tuner .dv-law{display:none}

.dv-chip{font:inherit;font-size:11.5px;font-weight:600;color:var(--txt);padding:4px 9px;border-radius:12px;border:1px solid rgba(255,255,255,.2);background:rgba(255,255,255,.07);cursor:pointer;text-shadow:none;line-height:1.2;text-align:left}
.dv-chip:hover{background:rgba(255,211,107,.2);border-color:var(--gold)}
.dv-chip:disabled{opacity:.42;cursor:default;background:rgba(255,255,255,.04);border-color:rgba(255,255,255,.12)}
.dv-chip.is-on{background:rgba(255,211,107,.24);border-color:var(--gold);color:#fff3d0}
.dv-chip.is-close{margin-left:auto;font-size:10.5px;color:var(--dim)}
.dv-chip.is-more{border-style:dashed;color:var(--dim)}
.dv-chip.is-fact{border-color:rgba(111,242,224,.45);max-width:330px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dv-chip.is-lie{border-color:rgba(216,67,46,.6);color:#ffc9bd}
.dv-chip.is-warm{border-color:rgba(255,160,190,.55);color:#ffd9e4}
.dv-chip.is-follow{border-color:rgba(111,242,224,.6);background:rgba(111,242,224,.1)}
.dv-chip.is-why{border-color:var(--gold);background:rgba(255,211,107,.16);color:#fff3d0;font-weight:800}
.dv-chip.is-verb{border-radius:3px;font-weight:800;font-size:11px;letter-spacing:.04em;padding:4px 10px}
.dv-chip.is-toggle{border-radius:3px;font-size:10.5px;padding:3px 7px}
.dv-badge{display:inline-block;margin-left:6px;padding:1px 6px;border-radius:2px;font-size:9px;font-weight:800;font-style:normal;letter-spacing:.06em;text-transform:uppercase;background:rgba(255,255,255,.12);color:var(--dim);white-space:nowrap}
.dv-badge.is-good{background:rgba(120,220,140,.22);color:#a9efb6}.dv-badge.is-bad{background:rgba(216,67,46,.3);color:#ffb4a3}

.dv-talk{position:absolute;left:0;right:0;bottom:12px;display:none;justify-content:center;pointer-events:auto}
.dv-talk.is-on{display:flex}
.dv-talk-panel{width:1010px;max-width:calc(100% - 24px);padding:10px 14px 12px;background:rgba(10,12,18,.985);border-top:2px solid var(--gold);text-shadow:none}
.dv-talk-head{display:flex;align-items:baseline;gap:10px}
.dv-talk-name{font-size:18px;font-weight:800}
.dv-talk-role{font-size:12px;color:var(--gold);font-weight:700}
.dv-talk-doing{font-size:11.5px;color:var(--dim)}
.dv-talk-stance{padding:1px 6px;border-radius:2px;font-size:9px;font-weight:800;letter-spacing:.1em;background:rgba(255,255,255,.12);color:var(--dim);text-transform:uppercase}
.dv-talk-stance.is-good{background:rgba(120,220,140,.22);color:#a9efb6}.dv-talk-stance.is-bad{background:rgba(216,67,46,.3);color:#ffb4a3}
.dv-talk-ear{display:flex;align-items:center;gap:10px;margin-top:6px;padding:5px 8px;background:rgba(255,255,255,.05);border-radius:3px}
.dv-talk-earshot{font-size:12px;font-weight:700;color:var(--dim)}
.dv-talk-earshot.is-heard{color:#ffe2a0}.dv-talk-earshot.is-private{color:var(--qi)}
.dv-talk-coin{margin-left:auto;font-size:11px;color:var(--gold)}
.dv-talk-body{display:flex;gap:14px;margin-top:8px}
.dv-talk-left{flex:1;min-width:0}
.dv-talk-right{width:236px;flex:none;display:flex;flex-direction:column;gap:5px;padding-left:12px;border-left:1px solid var(--line)}
.dv-talk-log{height:128px;overflow-y:auto;padding:6px 9px;background:rgba(0,0,0,.34);border:1px solid rgba(255,255,255,.1);border-radius:3px;user-select:text}
.dv-talk-line{margin:2px 0;font-size:13px;line-height:1.4}
.dv-talk-line>b{margin-right:7px;font-size:10px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--gold)}
.dv-talk-line.is-you>b{color:var(--qi)}
.dv-talk-line.is-you .dv-talk-said{color:#cfe9e4}
.dv-talk-line.is-note{font-size:11.5px;font-style:italic;color:var(--dim)}
.dv-talk-part{font:inherit;color:#ffe2a0;background:none;border:0;border-bottom:1px dotted rgba(255,226,160,.7);padding:0;cursor:pointer}
.dv-talk-part.is-place{color:#b8e6ff;border-bottom-color:rgba(184,230,255,.7)}
.dv-talk-part.is-fact{color:#9ff5e8;border-bottom-color:rgba(159,245,232,.7)}
.dv-talk-part:hover{color:#fff}
.dv-talk-follow{display:flex;flex-wrap:wrap;align-items:center;gap:5px;min-height:26px;margin-top:5px}
.dv-talk-fcap{font-size:10px;font-weight:800;letter-spacing:.08em;color:var(--qi)}
.dv-talk-cap{margin:7px 0 4px;font-size:9px;font-weight:800;letter-spacing:.16em;color:var(--dim)}
.dv-talk-quick{display:grid;grid-template-columns:1fr 1fr;gap:5px}
.dv-chip.is-quick{display:flex;align-items:center;border-radius:3px;padding:5px 8px;font-size:12.5px;font-weight:700;white-space:nowrap;overflow:hidden}
.dv-chip.is-quick i{margin-left:8px;font-size:10px;font-style:normal;font-weight:500;color:var(--dim);overflow:hidden;text-overflow:ellipsis}
.dv-talk-verbs{display:flex;flex-wrap:wrap;gap:4px}
.dv-talk-options{margin-top:6px;height:112px;overflow-y:auto;padding-right:4px}
.dv-talk-row{display:flex;gap:8px;margin-bottom:5px}
.dv-talk-rowcap{width:98px;flex:none;padding-top:5px;font-size:10px;font-weight:700;color:var(--dim);text-align:right}
.dv-talk-rowchips{flex:1;display:flex;flex-wrap:wrap;gap:4px}
.dv-talk-none{padding:6px 2px;font-size:11.5px;font-style:italic;color:var(--dim)}
.dv-chip.is-action{border-radius:3px;padding:6px 9px;display:flex;flex-direction:column;gap:1px}
.dv-chip.is-action b{font-size:12.5px;font-weight:800}
.dv-chip.is-action i{font-size:10.5px;font-style:normal;color:var(--dim);line-height:1.25}
.dv-chip.is-action.is-good{border-color:rgba(120,220,140,.6)}.dv-chip.is-action.is-bad{border-color:rgba(216,67,46,.6)}
.dv-root.is-mouse .dv-hotbar,.dv-root.is-mouse .dv-vitals,.dv-root.is-mouse .dv-speed,.dv-root.is-mouse .dv-hint,.dv-root.is-mouse .dv-xh,.dv-root.is-mouse .dv-pips,.dv-root.is-mouse .dv-prompt,.dv-root.is-mouse .dv-job{opacity:0}

.dv-ledger-tabrow{margin-top:7px}
.dv-ledger-col.is-side{width:360px}
.dv-ledger-table td.is-cargo{max-width:340px;color:var(--txt)}
.dv-ledger-coin.is-none{color:var(--dim)}
.dv-ledger-coin.is-bad span{color:#ff8a73}
.dv-ledger-jobs>.is-feud,.dv-ledger-jobs>.is-tense{color:#ffb4a3}
.dv-ledger-jobs>.is-allied{color:#9be7a8}
.dv-vil-town{font-size:10px;font-weight:800;letter-spacing:.16em;text-transform:uppercase;color:var(--qi);margin-bottom:1px}

/* ------------------------------------------------------------------ compass strip (top centre) + alarm pointer */
.dv-compass{position:absolute;left:50%;top:74px;width:340px;height:20px;margin-left:-170px;transition:opacity .18s}
.dv-compass-win{position:absolute;inset:0;overflow:hidden;border-top:1px solid var(--line);border-bottom:1px solid var(--line);
  background:linear-gradient(90deg,rgba(10,12,18,0),rgba(10,12,18,.62) 16%,rgba(10,12,18,.62) 84%,rgba(10,12,18,0));
  -webkit-mask-image:linear-gradient(90deg,transparent,#000 13%,#000 87%,transparent);mask-image:linear-gradient(90deg,transparent,#000 13%,#000 87%,transparent)}
.dv-compass-tape{position:absolute;left:50%;top:0;width:0;height:100%;will-change:transform}
.dv-compass-tick{position:absolute;top:0;width:1px;height:5px;margin-left:-.5px;background:rgba(245,240,228,.42)}
.dv-compass-pt{position:absolute;top:4px;transform:translateX(-50%);font-size:9px;font-weight:800;letter-spacing:.06em;color:var(--dim);white-space:nowrap}
.dv-compass-pt.is-card{top:2px;font-size:12px;color:var(--txt)}
.dv-compass-pt.is-n{color:var(--gold)}
.dv-compass-nose{position:absolute;left:50%;top:-4px;margin-left:-4px;border:4px solid transparent;border-bottom:0;border-top:5px solid var(--gold);filter:drop-shadow(0 1px 1px rgba(0,0,0,.8))}
.dv-compass-marks{position:absolute;left:50%;top:0;width:0;height:100%}
.dv-compass-mk{--c:var(--txt);position:absolute;left:0;top:0;visibility:hidden;will-change:transform}
.dv-compass-mk>i{position:absolute;left:-4px;top:16px;width:8px;height:8px;background:var(--c);transform:rotate(45deg);box-shadow:0 0 0 1px rgba(0,0,0,.7)}
.dv-compass-mk>span{position:absolute;left:0;top:28px;transform:translateX(-50%);font-size:9.5px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;white-space:nowrap;color:var(--c);opacity:0;transition:opacity .15s}
.dv-compass-mk.is-named>span{opacity:1}
.dv-compass-mk.is-alarm{--c:#ff6a5a;z-index:2}.dv-compass-mk.is-contract{--c:var(--gold)}.dv-compass-mk.is-escort{--c:var(--qi)}
.dv-compass-mk.is-alarm>i{animation:dv-alarm-pulse .9s ease-in-out infinite}
.dv-compass-mk.is-left>i,.dv-compass-mk.is-right>i{top:15px;width:0;height:0;background:none;box-shadow:none;transform:none;border:5px solid transparent;filter:drop-shadow(0 0 1px rgba(0,0,0,.9))}
.dv-compass-mk.is-left>i{left:-8px;border-left:0;border-right:7px solid var(--c)}
.dv-compass-mk.is-right>i{left:1px;border-right:0;border-left:7px solid var(--c)}
.dv-compass-mk.is-left>span{transform:translateX(-12px)}
.dv-compass-mk.is-right>span{transform:translateX(-100%) translateX(12px)}
.dv-root.is-ledger .dv-compass,.dv-root.is-mouse .dv-compass{opacity:0}
@keyframes dv-alarm-pulse{0%,100%{opacity:1}50%{opacity:.5}}
.dv-alarm-ptr{--c:#ff6a5a;position:absolute;left:0;top:0;width:0;height:0;visibility:hidden;transform-origin:0 0;will-change:transform}
.dv-alarm-arrow{position:absolute;left:-13px;top:-13px;width:26px;height:26px;filter:drop-shadow(0 1px 2px rgba(0,0,0,.95))}
.dv-alarm-arrow::before{content:"";position:absolute;inset:0;background:var(--c);clip-path:polygon(50% 100%,6% 12%,50% 34%,94% 12%);animation:dv-alarm-pulse .9s ease-in-out infinite}
.dv-alarm-text{position:absolute;left:0;top:0;padding:2px 8px 3px;font-size:11.5px;font-weight:800;letter-spacing:.08em;white-space:nowrap;color:#ffe1da;
  background:rgba(10,12,18,.78);border-left:2px solid var(--c);border-right:2px solid var(--c);text-shadow:0 1px 2px rgba(0,0,0,.85)}
.dv-alarm-ptr.is-spot .dv-alarm-arrow{left:-7px;top:-13px;width:14px;height:13px}
.dv-alarm-ptr.is-spot .dv-alarm-text{padding:1px 6px 2px;font-size:9.5px;letter-spacing:.12em}
.dv-ledger-tabs{display:flex;align-items:center;gap:6px}
.dv-ledger-tab{padding:3px 11px;border-radius:3px 3px 0 0;font-size:11px;font-weight:800;letter-spacing:.08em;color:var(--dim);background:rgba(255,255,255,.05);border-bottom:2px solid transparent}
.dv-ledger-tab.is-on{color:var(--txt);background:rgba(111,242,224,.14);border-bottom-color:var(--qi)}
.dv-ledger-tabhint{margin-left:8px;font-size:10.5px;color:var(--dim)}
.dv-chron{display:none;gap:16px;margin-top:4px}
.dv-chron.is-on{display:flex}
.dv-chron-main{flex:1;min-width:0}
.dv-chron-col{width:300px;flex:none;min-width:0;max-height:552px;overflow:hidden}
.dv-chron-col:last-child{width:340px}
.dv-chron-filters{display:flex;align-items:center;gap:5px;margin:8px 0 5px}
.dv-chron-filter{padding:2px 9px;border-radius:10px;font-size:10.5px;font-weight:700;color:var(--dim);border:1px solid rgba(255,255,255,.16)}
.dv-chron-filter.is-on{color:#17130a;background:var(--gold);border-color:var(--gold);text-shadow:none}
.dv-chron-lines{max-height:520px;overflow:hidden}
.dv-chron-line{display:flex;gap:8px;padding:3px 4px;font-size:11.5px;line-height:1.35;border-top:1px solid rgba(255,255,255,.07)}
.dv-chron-when{width:92px;flex:none;color:var(--dim);font-size:10.5px}
.dv-chron-card{width:74px;flex:none;font-size:9px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--gold);padding-top:1px}
.dv-chron-line.is-bad .dv-chron-card{color:#ff8a73}.dv-chron-line.is-good .dv-chron-card{color:#9be7a8}
.dv-chron-text{flex:1;min-width:0}
.dv-chron-text .dv-badge{white-space:normal;margin:2px 5px 0 0}
.dv-chron-list>div{padding:2px 4px;font-size:11.5px;line-height:1.35;border-top:1px solid rgba(255,255,255,.07)}
.dv-chron-list>.is-bad{color:#ffb4a3}.dv-chron-list>.is-good{color:#a9efb6}.dv-chron-list>.is-doubted{color:var(--dim);font-style:italic}
.dv-chron-reg{display:flex;align-items:center;gap:6px;padding:1.5px 4px;font-size:11px;border-top:1px solid rgba(255,255,255,.07);white-space:nowrap}
.dv-chron-reg .is-name{flex:1;min-width:104px;overflow:hidden;text-overflow:ellipsis;font-weight:700}
.dv-chron-reg .is-num{color:var(--dim);font-size:10px}
.dv-chron-reg .is-vote{width:48px;text-align:right;color:var(--dim);font-size:10px}
.dv-chron-reg .is-vote.is-yes{color:#9be7a8;font-weight:800}

.dv-desk{position:absolute;inset:0;display:none;align-items:center;justify-content:center;background:radial-gradient(ellipse at center,rgba(6,8,12,.3),rgba(6,8,12,.6));pointer-events:auto}
.dv-desk.is-on{display:flex}
.dv-desk-panel{width:760px;max-height:calc(100% - 30px);display:flex;flex-direction:column;padding:14px 18px 12px;background:rgba(12,14,20,.985);border-top:2px solid var(--gold);text-shadow:none}
.dv-desk-body{margin-top:6px;overflow:hidden;display:flex;flex-direction:column;min-height:0}
.dv-desk-note{margin-bottom:4px;font-size:11px;color:var(--dim)}
.dv-desk-rows{display:flex;flex-direction:column;gap:3px}
.dv-desk-rows.is-scroll{max-height:232px;overflow-y:auto;padding-right:4px}
.dv-desk-row{display:flex;align-items:center;gap:10px;padding:4px 9px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.09);border-radius:3px}
.dv-desk-mid{flex:1;min-width:0;display:flex;flex-direction:column}
.dv-desk-mid b{font-size:12.5px;font-weight:800}
.dv-desk-mid i{font-size:10.5px;font-style:normal;color:var(--dim)}
.dv-desk-btns{display:flex;gap:4px;flex:none;flex-wrap:wrap;justify-content:flex-end;max-width:470px}
.dv-desk-foot{display:flex;align-items:center;margin-top:10px;font-size:11.5px;color:#ffe2a0}

/* ------------------------------------------------------------------ perf readout */
.dv-perf{position:absolute;left:18px;bottom:92px;display:none;padding:5px 8px;white-space:pre;font:10.5px/1.4 ui-monospace,"SF Mono",Menlo,Consolas,monospace;color:rgba(200,255,246,.92)}
.dv-perf.is-on{display:block}
/* ---- the realm: Notice Board pages, the contracts the player holds, the desk's Realm page ---- */
.dv-board-panel.is-wide{width:660px}
.dv-board-tabs{display:flex;gap:6px;margin-top:8px}
.dv-board-tab{padding:2px 10px;border-radius:3px;border:1px solid rgba(255,255,255,.16);font-size:10px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:var(--dim)}
.dv-board-tab.is-on{border-color:var(--gold);color:var(--gold);background:rgba(255,211,107,.12)}
.dv-board-tabs+.dv-board-sub{margin-top:8px}
.dv-board-row.is-sel{background:rgba(255,255,255,.12);box-shadow:inset 3px 0 0 var(--txt)}
.dv-board-row.is-sel.is-active{background:rgba(255,211,107,.18);box-shadow:inset 3px 0 0 var(--gold)}
.dv-board-tag.is-dim{background:rgba(255,255,255,.1);color:var(--dim)}
.dv-board-tag.is-bad{background:rgba(216,67,46,.28);color:#ffb4a3}
.dv-board-tag.is-good{background:rgba(120,220,140,.2);color:#9be7a8}
.dv-board-pay>i{display:block;margin-top:2px;font-style:normal;font-size:10.5px;font-weight:600;color:var(--dim)}
.dv-board-empty{padding:16px 12px;font-size:12px;line-height:1.4;color:var(--dim);text-align:center;border:1px dashed rgba(255,255,255,.16);border-radius:3px}
.dv-contracts{position:absolute;left:14px;top:196px;width:232px;padding:6px 10px 7px;border-left:2px solid var(--gold);opacity:0;transition:opacity .18s}
.dv-contracts.is-on{opacity:1}
.dv-contracts-row{display:flex;justify-content:space-between;gap:8px;font-size:11.5px;line-height:1.45;white-space:nowrap}
.dv-contracts-row>span{overflow:hidden;text-overflow:ellipsis}
.dv-contracts-row>b{flex:none;font-weight:700;color:var(--dim)}
.dv-contracts-row.is-urgent>b{color:#ffb4a3}
.dv-root.is-ledger .dv-contracts,.dv-root.is-mouse .dv-contracts{opacity:0}
.dv-desk-tabs{display:flex;gap:6px;margin-top:8px}
.dv-desk-row.is-sel{border-color:var(--gold);background:rgba(255,211,107,.1)}
.dv-desk-keys{margin:0 12px 0 14px;font-size:10.5px;color:var(--dim);white-space:nowrap}
.dv-desk-foot .dv-chip.is-close{white-space:nowrap;flex:none}
.dv-ledger-contracts{width:100%;border-collapse:collapse;font-size:11.5px}
.dv-ledger-contracts td{padding:2px 4px;border-top:1px solid rgba(255,255,255,.07);white-space:nowrap}
.dv-ledger-contracts td.is-dim{color:var(--dim)}
.dv-ledger-contracts td.is-num{text-align:right}
.dv-ledger-contracts td.is-mark{color:var(--gold);font-size:9px;font-weight:800;letter-spacing:.1em;text-align:right}
.dv-ledger-jobs>.is-famine{color:#ffb4a3}.dv-ledger-jobs>.is-feast{color:#9be7a8}
`;

let injected = false;

export function injectStyles(): void {
  if (injected || typeof document === 'undefined') return;
  injected = true;
  const style = document.createElement('style');
  style.id = 'dv-hud-styles';
  style.textContent = CSS + GEAR_CSS + WORKBENCH_CSS;
  document.head.appendChild(style);
}
