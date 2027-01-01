/**
 * CSS of the Inventory, Trade and Forge panels, appended to the HUD stylesheet (`styles.ts`).
 * Same language as the rest: ink plates, gold for what is yours, cyan for Qi. Everything sits
 * inside `.dv-hud`, so it scales with `--dv-k` like the rest of the HUD.
 */
export const GEAR_CSS = /* css */ `
.dv-inv{position:absolute;inset:0;display:none;align-items:center;justify-content:center;background:radial-gradient(ellipse at center,rgba(6,8,12,.22),rgba(6,8,12,.5));pointer-events:auto}
.dv-inv.is-on{display:flex}
.dv-inv.is-dragging,.dv-inv.is-dragging *{cursor:grabbing}
.dv-inv-panel{width:1090px;max-width:calc(100% - 24px);max-height:calc(100% - 24px);display:flex;flex-direction:column;padding:12px 16px 12px;background:rgba(12,14,20,.985);border-top:2px solid var(--gold);text-shadow:none}
.dv-inv-head{display:flex;align-items:baseline;gap:14px}
.dv-inv-sub{font-size:12px;color:var(--dim)}
.dv-inv-body{display:flex;gap:16px;margin-top:2px;min-height:0}
.dv-inv-left{width:300px;flex:none;display:flex;flex-direction:column;min-height:0}
.dv-inv-mid{flex:none}
.dv-inv-right{flex:1;min-width:0;padding-left:14px;border-left:1px solid var(--line)}
.dv-inv-equip{display:grid;grid-template-columns:1fr 1fr 1fr;gap:5px}
.dv-inv-bag{display:grid;grid-template-columns:repeat(6,80px);grid-auto-rows:66px;gap:5px}
.dv-inv-cell{position:relative;height:66px;min-width:0;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:3px 3px 2px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.12);border-radius:3px;overflow:hidden;cursor:pointer;touch-action:none}
.dv-inv-equip .dv-inv-cell{height:76px;padding-top:13px}
.dv-inv-cell.is-empty{cursor:default;background:rgba(0,0,0,.22)}
.dv-inv-cell:not(.is-empty):hover{background:rgba(255,211,107,.12)}
.dv-inv-cell.is-sel{border-color:var(--gold);box-shadow:inset 0 0 0 1px var(--gold)}
.dv-inv-cell.is-over{border-color:var(--qi);background:rgba(111,242,224,.14)}
.dv-inv-cell.is-t0 .dv-inv-glyph{color:#d9a066}.dv-inv-cell.is-t1 .dv-inv-glyph{color:#cfd6e2}
.dv-inv-cell.is-t2 .dv-inv-glyph{color:var(--qi)}.dv-inv-cell.is-t3 .dv-inv-glyph{color:var(--gold)}
.dv-inv-cell.is-look .dv-inv-glyph{color:#e6b8ff}
.dv-inv-cell.is-t0{border-bottom-color:#a8743c}.dv-inv-cell.is-t1{border-bottom-color:#9aa3b2}
.dv-inv-cell.is-t2{border-bottom-color:var(--qi)}.dv-inv-cell.is-t3{border-bottom-color:var(--gold)}
.dv-inv-glyph{font-size:15px;font-weight:900;line-height:1.05;margin-bottom:2px}
.dv-inv-name{max-width:100%;font-size:8.5px;line-height:1.12;text-align:center;color:var(--txt);display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.dv-inv-none{font-size:10px;color:rgba(245,240,228,.42)}
.dv-inv-slotcap{position:absolute;left:4px;top:2px;font-size:8px;font-style:normal;font-weight:800;letter-spacing:.07em;text-transform:uppercase;color:var(--dim)}
.dv-inv-handcap{position:absolute;right:4px;top:2px;font-size:8px;font-style:normal;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:var(--gold)}
.dv-inv-looks{display:flex;flex-wrap:wrap;gap:4px;max-height:84px;overflow-y:auto}
.dv-inv-looks .dv-chip{font-size:10.5px;padding:3px 8px}
.dv-inv-note{margin-top:6px;font-size:10.5px;line-height:1.35;color:var(--dim)}
.dv-inv-coin{display:flex;align-items:center;gap:6px;margin-top:8px;font-size:11px;color:var(--dim)}
.dv-inv-coin b{font-size:16px;color:var(--gold)}
.dv-inv-carry{display:flex;justify-content:space-between;gap:10px;padding:1.5px 0;font-size:11.5px}
.dv-inv-carry b{font-weight:700}
.dv-inv-carry.is-zero{color:rgba(245,240,228,.4)}.dv-inv-carry.is-none{font-style:italic;color:var(--dim)}
.dv-inv-foot{display:flex;align-items:flex-end;gap:14px;margin-top:10px;padding-top:9px;border-top:1px solid var(--line)}
.dv-inv-card{flex:1;min-width:0;min-height:96px}
.dv-inv-cardnone{padding-top:36px;font-size:11.5px;font-style:italic;color:var(--dim)}
.dv-inv-cardhead{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap}
.dv-inv-cardhead b{font-size:14px;font-weight:800;color:#fff3d0}
.dv-inv-cardhead span{font-size:10.5px;color:var(--dim)}
.dv-inv-stats{display:grid;grid-template-columns:repeat(4,1fr);gap:1px 16px;margin-top:5px}
.dv-inv-stat{display:flex;justify-content:space-between;gap:8px;font-size:11px;border-bottom:1px solid rgba(255,255,255,.06)}
.dv-inv-stat span{color:var(--dim)}.dv-inv-stat b{font-weight:700}
.dv-inv-card .dv-inv-note{margin-top:4px;color:var(--txt)}
.dv-inv-foot .dv-chip.is-close,.dv-inv-foot .dv-chip.is-save{white-space:nowrap;flex:none}
.dv-inv-ghost{position:absolute;z-index:5;transform:translate(-50%,-115%);padding:4px 9px;font-size:11px;font-weight:800;white-space:nowrap;color:#17130a;background:var(--gold);border-radius:3px;box-shadow:0 3px 10px rgba(0,0,0,.5);pointer-events:none}
.dv-trade-panel{width:1236px}
.dv-trade-tabs{display:flex;gap:6px;margin-left:auto}
.dv-trade-left{width:452px;flex:none;display:flex;flex-direction:column;min-height:0}
.dv-trade-row{display:grid;grid-template-columns:64px 60px 44px 44px 50px 1fr;align-items:center;gap:0 6px;padding:4px 0;font-size:12px;border-bottom:1px solid rgba(255,255,255,.06)}
.dv-trade-row.is-head{padding:0 0 3px;font-size:8.5px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:var(--dim);border-bottom-color:var(--line)}
.dv-trade-row b{font-weight:700}
.dv-trade-num{text-align:right;font-variant-numeric:tabular-nums}
.dv-trade-num.is-ask{color:#ffc9a0}.dv-trade-num.is-bid{color:#b8e6c0}.dv-trade-num.is-zero{color:rgba(245,240,228,.4)}
.dv-trade-row.is-head .dv-trade-num{color:var(--dim)}
.dv-trade-btns{display:flex;justify-content:flex-end;gap:10px}
.dv-trade-row.is-head .dv-trade-btns i{width:74px;font-style:normal;text-align:center}
.dv-trade-pair{display:flex;gap:4px;width:74px;flex:none}
.dv-trade-btn{font:inherit;width:35px;height:22px;flex:none;padding:0;font-size:11px;font-weight:800;line-height:1;color:#17130a;background:var(--gold);border:0;border-radius:3px;cursor:pointer;text-shadow:none}
.dv-trade-btn.is-sell{background:#9be7a8}
.dv-trade-btn.is-wide{width:74px}
.dv-trade-btn:hover{filter:brightness(1.15)}
.dv-trade-btn.is-off{color:rgba(245,240,228,.5);background:rgba(255,255,255,.08);box-shadow:inset 0 0 0 1px rgba(255,255,255,.14)}
.dv-trade-service{display:flex;align-items:center;gap:10px;padding:4px 0;border-bottom:1px solid rgba(255,255,255,.06)}
.dv-trade-words{flex:1;min-width:0;display:flex;flex-direction:column}
.dv-trade-words b{font-size:12px;font-weight:700}
.dv-trade-words span{font-size:10px;line-height:1.25;color:var(--dim)}
.dv-trade-price{flex:none;display:flex;align-items:baseline;gap:5px;font-size:10px;color:var(--dim)}
.dv-trade-price b{font-size:13px;color:var(--gold)}
.dv-trade-service .dv-trade-pair{justify-content:flex-end}
.dv-trade-look{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:2px 0;font-size:12px;border-bottom:1px solid rgba(255,255,255,.06)}
.dv-trade-look b{font-weight:600}
.dv-trade-look.is-owned b{color:#e6b8ff}
.dv-trade-look .dv-trade-btn{height:19px}
.dv-trade-btn.is-fee{width:62px}
.dv-trade-wide{width:973px;flex:none;min-height:300px;display:flex;flex-direction:column}
.dv-trade-lookcols{display:grid;grid-template-columns:repeat(3,1fr);gap:0 26px}
.dv-trade-lookcol .dv-ledger-cap{margin-top:9px}
.dv-trade-look{min-height:26px}
.dv-trade-tag{width:62px;text-align:center;font-size:9.5px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#e6b8ff}
.dv-trade-left .dv-ledger-cap:first-child{margin-top:9px}
.dv-forge-grid{display:grid;grid-template-columns:1fr 106px 106px;align-items:center;gap:0 8px;padding:2px 0;font-size:12px;border-bottom:1px solid rgba(255,255,255,.06)}
.dv-forge-grid.is-head{padding:0 0 3px;font-size:8.5px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:var(--dim);border-bottom-color:var(--line)}
.dv-forge-grid.is-head span+span{text-align:center}
.dv-forge-grid.is-launcher{grid-template-columns:1fr 106px}
.dv-forge-grid b{font-weight:700}
.dv-forge-cell{font:inherit;height:20px;padding:0;font-size:11px;font-weight:800;line-height:1;color:#17130a;background:var(--gold);border:0;border-radius:3px;cursor:pointer;text-shadow:none}
.dv-forge-cell:hover{filter:brightness(1.15)}
.dv-forge-cell.is-off{color:rgba(245,240,228,.55);background:rgba(255,255,255,.08);box-shadow:inset 0 0 0 1px rgba(255,255,255,.14)}
.dv-forge-cell.is-sel{box-shadow:0 0 0 2px #fff}
.dv-forge-cell.is-off.is-sel{box-shadow:0 0 0 2px rgba(255,255,255,.85)}
.dv-forge-smith{margin-top:auto;padding-top:7px;font-size:10.5px;line-height:1.35;color:#9be7a8}
.dv-forge-smith.is-away{color:#ffc9a0}
.dv-forge-scroll{min-height:0;max-height:212px;overflow-y:auto;padding-right:4px}
.dv-forge-scroll.is-tall{max-height:262px}
.dv-forge-scroll.is-tall .dv-ledger-cap:first-child{margin-top:9px}
.dv-forge-piece{font:inherit;color:inherit;text-align:left;width:100%;display:flex;align-items:center;gap:8px;padding:3px 6px 3px 3px;background:none;border:0;border-bottom:1px solid rgba(255,255,255,.06);cursor:pointer;text-shadow:none}
.dv-forge-piece:hover{background:rgba(255,255,255,.05)}
.dv-forge-piece.is-sel{background:rgba(255,211,107,.12);box-shadow:inset 2px 0 0 var(--gold)}
.dv-forge-piece em{flex:none;font-style:normal;font-size:11px;font-weight:800;color:var(--gold)}
.dv-forge-piece.is-off em{color:rgba(245,240,228,.5)}
.dv-forge-shelf{display:flex;align-items:center;gap:8px;padding:3px 0;border-bottom:1px solid rgba(255,255,255,.06)}
.dv-forge-words{flex:1;min-width:0;display:flex;flex-direction:column}
.dv-forge-words b{font-size:12px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dv-forge-words span{font-size:10px;line-height:1.25;color:var(--dim);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dv-forge-words span.is-why{color:#ffc9a0}
.dv-forge-glyph{flex:none;width:24px;height:24px;display:flex;align-items:center;justify-content:center;font-style:normal;font-size:10px;font-weight:800;border-radius:3px;background:rgba(255,255,255,.07);box-shadow:inset 0 0 0 1px rgba(255,255,255,.16)}
.dv-forge-glyph.is-t0{color:#d9a066;box-shadow:inset 0 -2px 0 #a8743c,inset 0 0 0 1px rgba(255,255,255,.16)}
.dv-forge-glyph.is-t1{color:#cfd6e2;box-shadow:inset 0 -2px 0 #9aa3b2,inset 0 0 0 1px rgba(255,255,255,.16)}
.dv-forge-glyph.is-t2{color:var(--qi);box-shadow:inset 0 -2px 0 var(--qi),inset 0 0 0 1px rgba(255,255,255,.16)}
.dv-forge-glyph.is-t3{color:var(--gold);box-shadow:inset 0 -2px 0 var(--gold),inset 0 0 0 1px rgba(255,255,255,.16)}
.dv-forge-card{width:505px;flex:none;display:flex;flex-direction:column;min-height:300px;padding:9px 0 0}
.dv-forge-title{font-size:15px;font-weight:800;line-height:1.2}
.dv-forge-sub{margin:1px 0 7px;font-size:10.5px;line-height:1.35;color:var(--dim)}
.dv-forge-line{display:grid;grid-template-columns:1fr 64px 64px 64px 64px;align-items:center;gap:0 6px;padding:4px 0;font-size:12px;border-bottom:1px solid rgba(255,255,255,.06)}
.dv-forge-line.is-head{padding:0 0 3px;font-size:8.5px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:var(--dim);border-bottom-color:var(--line)}
.dv-forge-line.is-head .dv-trade-num{color:var(--dim)}
.dv-forge-line b{font-weight:700}
.dv-forge-line.is-short b{color:#ff9d88}
.dv-forge-line .dv-trade-num.is-bad{color:#ff9d88;font-weight:800}
.dv-forge-line.is-sum{grid-template-columns:1fr auto}
.dv-forge-line.is-sum b{font-weight:600;color:var(--dim)}
.dv-forge-line.is-total{border-bottom:0}
.dv-forge-line.is-total b{font-weight:800;color:var(--txt)}
.dv-forge-line.is-total .dv-trade-num{font-size:14px;font-weight:800;color:var(--gold)}
.dv-forge-foot{margin-top:auto;display:flex;align-items:flex-end;gap:12px;padding-top:6px}
.dv-forge-verdict{flex:1;min-width:0;font-size:10.5px;line-height:1.35;color:var(--dim)}
.dv-forge-verdict.is-bad{font-size:12px;font-weight:700;color:#ff9d88}
.dv-trade-btn.is-shelf{width:104px;white-space:nowrap}
.dv-trade-btn.is-work{width:auto;height:26px;padding:0 14px;font-size:12px;white-space:nowrap}
.dv-trade-tabs .dv-chip{white-space:nowrap}
.dv-trade-says{flex:1;min-width:0;min-height:50px}
.dv-trade-greeting{font-size:11.5px;line-height:1.35;font-style:italic;color:var(--txt)}
.dv-trade-note{margin-top:4px;font-size:11.5px;font-weight:700;color:var(--dim)}
.dv-trade-note.is-good{color:#9be7a8}.dv-trade-note.is-bad{color:#ff9d88}
.dv-root.is-gear .dv-top{top:8px;z-index:6}
.dv-root.is-gear .dv-vil{opacity:0}
`;
