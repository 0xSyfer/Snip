/* Snip — styles of the app shown on x.com (inside a shadow root, so X's CSS never leaks in). */
(function (root) {
  root.SNIP_CSS = `
:host{all:initial}
*{box-sizing:border-box;margin:0;padding:0;font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text","Inter","Segoe UI",system-ui,sans-serif;-webkit-font-smoothing:antialiased}
button,input,select{font:inherit;color:inherit}
button{cursor:pointer;border:0;background:none}
[hidden]{display:none!important}
.ov{--bg:#fff;--bg2:#F7F7F8;--card:#fff;--line:#EDEDF0;--line2:#E2E2E7;--ink:#0F1419;--soft:#536471;--muted:#8B98A5;--red:#FF3347;--red2:#E8243A;--redsoft:rgba(255,51,71,.08);--redline:rgba(255,51,71,.28);--green:#00A86B;--greensoft:rgba(0,168,107,.1);--blue:#1D9BF0;--field:#fff;--hover:#F4F4F6;--shadow:0 30px 90px rgba(15,20,25,.22),0 4px 16px rgba(15,20,25,.08);
position:fixed;inset:0;z-index:2147483000;display:grid;place-items:center;background:rgba(15,20,25,.38);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);animation:fade .18s ease-out;color:var(--ink)}
.ov[data-theme="dark"]{--bg:#0B0B0C;--bg2:#111113;--card:#141416;--line:#1F1F23;--line2:#2B2B30;--ink:#EDEDEF;--soft:#A1A1AA;--muted:#71717A;--red:#FF4757;--red2:#FF2E44;--redsoft:rgba(255,71,87,.12);--redline:rgba(255,71,87,.35);--green:#2FD58B;--greensoft:rgba(47,213,139,.12);--field:#0F0F11;--hover:#18181B;--shadow:0 30px 90px rgba(0,0,0,.6);background:rgba(0,0,0,.55)}
@keyframes fade{from{opacity:0}}
@keyframes rise{from{opacity:0;transform:translateY(10px) scale(.99)}}
.dlg{position:relative;width:min(1100px,96vw);height:min(860px,92vh);background:var(--bg);border-radius:22px;box-shadow:var(--shadow);display:grid;grid-template-rows:auto auto 1fr;overflow:hidden;animation:rise .22s cubic-bezier(.2,.8,.3,1)}
/* header */
.hd{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:16px 20px 14px 18px}
.brand{display:flex;align-items:center;gap:16px;min-width:0}
.logo{width:46px;height:46px;flex:none}
.logo .snip-crab{width:46px;height:46px;display:block}
.brand b{display:block;font-size:19px;font-weight:750;letter-spacing:-.3px}
.brand b i{font-style:normal;color:var(--red)}
.sub{display:block;font-size:13px;color:var(--soft);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sub a{color:var(--ink);font-weight:600;text-decoration:none}
.hd-r{display:flex;align-items:center;gap:8px}
.last{font-size:12.5px;color:var(--muted);margin-right:4px;white-space:nowrap}
.btn{height:36px;padding:0 14px;border-radius:999px;display:inline-flex;align-items:center;justify-content:center;gap:7px;font-size:13.5px;font-weight:650;white-space:nowrap;transition:background .15s,box-shadow .15s,opacity .15s,transform .1s}
.btn:active{transform:scale(.98)}
.btn:disabled{opacity:.45;cursor:default;transform:none}
.btn.ghost{box-shadow:inset 0 0 0 1px var(--line2);color:var(--ink)}
.btn.ghost:hover:not(:disabled){background:var(--hover)}
.btn.red{color:#fff;background:linear-gradient(180deg,#FF5466,var(--red2));box-shadow:0 6px 18px rgba(255,51,71,.28),inset 0 1px 0 rgba(255,255,255,.18)}
.btn.red:hover:not(:disabled){filter:brightness(1.05);box-shadow:0 8px 22px rgba(255,51,71,.36),inset 0 1px 0 rgba(255,255,255,.18)}
.btn.big{height:46px;padding:0 24px;font-size:15px}
.ib{width:36px;height:36px;border-radius:999px;display:grid;place-items:center;color:var(--soft)}
.ib:hover{background:var(--hover);color:var(--ink)}
/* stats */
.stats{display:grid;grid-template-columns:repeat(5,1fr);gap:10px;padding:0 20px 14px}
.st{padding:12px 14px;border-radius:14px;background:var(--bg2);border:1px solid var(--line);min-width:0}
.st span{display:flex;align-items:center;gap:6px;font-size:12px;font-weight:550;color:var(--soft);white-space:nowrap}
.st b{display:block;margin-top:3px;font-size:22px;font-weight:750;letter-spacing:-.5px;font-variant-numeric:tabular-nums}
.st b small{font-size:13px;font-weight:600;color:var(--muted);letter-spacing:0}
.st.hot{background:var(--redsoft);border-color:var(--redline)}
.st.hot b,.st.hot span{color:var(--red)}
.st.warn b small{color:var(--red)}
.diff.warn{border:1px solid var(--redline);background:var(--redsoft);color:var(--ink)}
.diff.warn svg{color:var(--red);flex:none}
.diff small{color:var(--muted)}
.diff .muted{color:var(--muted)}
.sub .ver{margin-left:7px;font-size:11px;font-weight:600;color:var(--muted)}
.presets button:disabled{opacity:.4;cursor:default}
.presets button:disabled:hover{background:none}
.empty small{line-height:1.5}
.diff{grid-column:1/-1;display:flex;align-items:center;gap:8px;padding:8px 12px;border-radius:12px;background:var(--bg2);border:1px dashed var(--line2);font-size:12.5px;color:var(--soft)}
.diff b{color:var(--ink)}
.diff .neg{color:var(--red)}
.diff .pos{color:var(--green)}
/* body */
.bd{display:grid;grid-template-columns:280px 1fr;min-height:0;border-top:1px solid var(--line)}
.side{overflow:auto;padding:16px 16px 24px 20px;border-right:1px solid var(--line);background:var(--bg)}
.side.off{opacity:.45;pointer-events:none}
.sec{padding:14px 0;border-bottom:1px solid var(--line)}
.sec:first-child{padding-top:2px}
.sec h4{font-size:11.5px;font-weight:700;letter-spacing:.4px;text-transform:uppercase;color:var(--muted);margin-bottom:10px}
.presets{display:flex;flex-direction:column;gap:4px}
.presets button{display:flex;align-items:center;justify-content:space-between;gap:8px;height:34px;padding:0 10px;border-radius:10px;font-size:13.5px;font-weight:550;color:var(--ink);text-align:left;transition:background .12s}
.presets button:hover{background:var(--hover)}
.presets button em{font-style:normal;font-size:12px;font-weight:650;color:var(--muted);font-variant-numeric:tabular-nums}
.presets button.on{background:var(--redsoft);color:var(--red)}
.presets button.on em{color:var(--red)}
.tg{display:flex;align-items:center;justify-content:space-between;gap:10px;min-height:32px;font-size:13.5px;cursor:pointer}
.tg input{position:absolute;opacity:0;pointer-events:none}
.tg i{position:relative;width:36px;height:21px;border-radius:99px;background:var(--line2);flex:none;transition:background .18s}
.tg i::after{content:"";position:absolute;top:2.5px;left:2.5px;width:16px;height:16px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.25);transition:transform .18s}
.tg input:checked+i{background:var(--red)}
.tg input:checked+i::after{transform:translateX(15px)}
.tg input:focus-visible+i{outline:2px solid var(--redline);outline-offset:2px}
.fld{display:flex;flex-direction:column;gap:7px;margin-top:8px;font-size:13px;color:var(--soft)}
.fld>span b{color:var(--ink);font-weight:650}
.fld input[type=number],.fld input[type=text],.fld input:not([type]){width:100%;height:34px;padding:0 10px;border-radius:9px;border:1px solid var(--line2);background:var(--field);font-size:13.5px;color:var(--ink);outline:none}
.fld input:focus{border-color:var(--red);box-shadow:0 0 0 3px var(--redsoft)}
.pair{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:6px}
.pair i{font-style:normal;font-size:12px;color:var(--muted)}
input[type=range]{-webkit-appearance:none;appearance:none;width:100%;height:20px;background:transparent}
input[type=range]::-webkit-slider-runnable-track{height:4px;border-radius:4px;background:linear-gradient(90deg,var(--red) var(--p,0%),var(--line2) var(--p,0%))}
input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:18px;height:18px;margin-top:-7px;border-radius:50%;background:#fff;border:2px solid var(--red);box-shadow:0 1px 4px rgba(0,0,0,.2)}
.note{margin-top:6px;font-size:12px;color:var(--muted);line-height:1.4}
.link{display:inline-flex;align-items:center;gap:5px;font-size:13px;font-weight:600;color:var(--soft)}
.link:hover{color:var(--red)}
.side .reset{margin-top:14px}
/* main */
.mn{display:grid;grid-template-rows:auto auto auto 1fr auto;min-width:0;min-height:0}
.tabs{display:flex;gap:4px;padding:12px 18px 0;border-bottom:1px solid var(--line)}
.tab{position:relative;height:40px;padding:0 12px;font-size:14px;font-weight:600;color:var(--soft);display:flex;align-items:center;gap:7px}
.tab em{font-style:normal;min-width:20px;height:20px;padding:0 6px;border-radius:99px;background:var(--bg2);border:1px solid var(--line);font-size:11.5px;font-weight:650;display:grid;place-items:center;color:var(--soft);font-variant-numeric:tabular-nums}
.tab:hover{color:var(--ink)}
.tab.on{color:var(--ink)}
.tab.on::after{content:"";position:absolute;left:10px;right:10px;bottom:-1px;height:3px;border-radius:3px;background:var(--red)}
.tab.on em{background:var(--red);border-color:var(--red);color:#fff}
.tools{display:flex;gap:8px;padding:12px 18px 8px}
.search{flex:1;display:flex;align-items:center;gap:8px;height:38px;padding:0 12px;border-radius:999px;background:var(--bg2);border:1px solid var(--line);color:var(--muted)}
.search:focus-within{border-color:var(--red);background:var(--field);box-shadow:0 0 0 3px var(--redsoft)}
.search input{flex:1;border:0;outline:0;background:none;font-size:14px;color:var(--ink);min-width:0}
.sort{height:38px;padding:0 34px 0 14px;border-radius:999px;border:1px solid var(--line);background:var(--bg2);font-size:13.5px;font-weight:550;appearance:none;outline:none;cursor:pointer;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%238B98A5' stroke-width='2.5' stroke-linecap='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E");background-repeat:no-repeat;background-position:right 13px center}
.lhead{display:flex;align-items:center;gap:12px;padding:6px 18px 8px;font-size:13px;color:var(--soft)}
.lhead .count b{color:var(--ink)}
.lhead .export{margin-left:auto}
.ck{position:relative;display:grid;place-items:center;width:20px;height:20px;flex:none;cursor:pointer}
.ck input{position:absolute;opacity:0;pointer-events:none}
.ck i{width:20px;height:20px;border-radius:6px;border:1.8px solid var(--line2);background:var(--field);display:grid;place-items:center;transition:background .12s,border-color .12s}
.ck input:checked+i{background:var(--red);border-color:var(--red)}
.ck input:checked+i::after{content:"";width:5px;height:9px;border:solid #fff;border-width:0 2.2px 2.2px 0;transform:translateY(-1px) rotate(45deg)}
.ck input:indeterminate+i{background:var(--red);border-color:var(--red)}
.ck input:indeterminate+i::after{content:"";width:9px;height:2.2px;background:#fff;border-radius:2px}
.list{overflow:auto;min-height:0;border-top:1px solid var(--line)}
.row{display:grid;grid-template-columns:auto 48px minmax(0,1fr) auto;align-items:center;gap:12px;padding:12px 18px;border-bottom:1px solid var(--line);transition:background .12s,opacity .2s}
.row:hover{background:var(--hover)}
.row.nock{grid-template-columns:48px minmax(0,1fr) auto}
.row.sel{background:var(--redsoft)}
.row.done{opacity:.55}
.av{width:48px;height:48px;border-radius:50%;object-fit:cover;background:var(--line);display:block}
.av.ph{display:grid;place-items:center;color:var(--muted)}
.who{min-width:0}
.l1{display:flex;align-items:center;gap:6px;min-width:0;font-size:15px}
.nm{font-weight:700;color:var(--ink);text-decoration:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:45%}
.nm:hover{text-decoration:underline}
.vf{flex:none}
.hdl{color:var(--soft);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:14px}
.chip{flex:none;display:inline-flex;align-items:center;gap:4px;height:20px;padding:0 7px;border-radius:6px;font-size:11.5px;font-weight:650;white-space:nowrap}
.chip.fy{color:var(--green);background:var(--greensoft)}
.chip.pr{color:var(--soft);background:var(--bg2);border:1px solid var(--line)}
.chip.gone{color:var(--red);background:var(--redsoft)}
.chip.dn{color:var(--soft);background:var(--bg2)}
.l2{margin-top:3px;font-size:13px;color:var(--soft);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.l2 b{color:var(--ink);font-weight:650}
.l2 .old{color:var(--red);font-weight:600}
.bio{margin-top:3px;font-size:13px;color:var(--soft);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.acts{display:flex;align-items:center;gap:6px}
.pill{height:32px;padding:0 14px;border-radius:999px;font-size:13px;font-weight:650;display:inline-flex;align-items:center;gap:6px;white-space:nowrap;transition:background .12s,color .12s,box-shadow .12s}
.pill.unf{color:var(--red);box-shadow:inset 0 0 0 1.5px var(--redline)}
.pill.unf:hover{background:var(--red);color:#fff;box-shadow:none}
.pill.soft{color:var(--soft);box-shadow:inset 0 0 0 1px var(--line2)}
.pill.soft:hover{color:var(--ink);background:var(--hover)}
.pill:disabled{opacity:.5;cursor:default}
.shield{width:32px;height:32px;border-radius:999px;display:grid;place-items:center;color:var(--muted)}
.shield:hover{background:var(--hover);color:var(--ink)}
.shield.on{color:var(--green)}
.when{font-size:12.5px;color:var(--muted);white-space:nowrap;margin-right:4px}
.more{padding:16px;text-align:center;font-size:12.5px;color:var(--muted)}
/* empty / scanning */
.empty{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;height:100%;padding:40px;text-align:center}
.empty .snip-crab{width:120px;height:120px;margin-bottom:6px}
.empty h3{font-size:22px;font-weight:750;letter-spacing:-.4px}
.empty p{max-width:420px;font-size:14px;line-height:1.5;color:var(--soft)}
.empty .btn{margin-top:10px}
.empty small{font-size:12px;color:var(--muted)}
.empty.err h3{color:var(--red)}
.prog{width:min(420px,80%);margin-top:8px}
.pbar{height:8px;border-radius:8px;background:var(--bg2);border:1px solid var(--line);overflow:hidden}
.pbar i{display:block;height:100%;width:0;background:linear-gradient(90deg,#FF6B75,var(--red));border-radius:inherit;transition:width .35s}
.pbar.indet i{width:35%;animation:indet 1.1s ease-in-out infinite}
@keyframes indet{from{transform:translateX(-100%)}to{transform:translateX(290%)}}
.ptxt{display:flex;justify-content:space-between;margin-top:8px;font-size:12.5px;color:var(--soft);font-variant-numeric:tabular-nums}
/* bottom bar */
.bar{display:flex;align-items:center;gap:12px;padding:12px 18px;border-top:1px solid var(--line);background:var(--bg)}
.bar .info{flex:1;min-width:0;font-size:13.5px;color:var(--soft)}
.bar .info b{color:var(--ink)}
.seg{display:inline-flex;padding:3px;gap:2px;border-radius:999px;background:var(--bg2);border:1px solid var(--line)}
.seg button{height:28px;padding:0 12px;border-radius:999px;font-size:12.5px;font-weight:600;color:var(--soft)}
.seg button.on{background:var(--card);color:var(--ink);box-shadow:0 1px 3px rgba(0,0,0,.12)}
.run{flex:1;min-width:0;display:flex;align-items:center;gap:12px}
.run .snip-crab{width:38px;height:38px;flex:none}
.run .rt{flex:1;min-width:0}
.run .rt p{font-size:13.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.run .rt p small{color:var(--muted);font-size:12.5px}
.run .pbar{margin-top:6px;height:6px}
.bar.warn .info{color:var(--red)}
/* confirm */
.modal{position:absolute;inset:0;display:grid;place-items:center;background:rgba(15,20,25,.32);backdrop-filter:blur(2px);z-index:5;animation:fade .15s}
.box{width:min(440px,90%);padding:24px;border-radius:20px;background:var(--bg);box-shadow:var(--shadow);text-align:center;animation:rise .18s cubic-bezier(.2,.8,.3,1)}
.box .snip-crab{width:84px;height:84px}
.box h3{margin-top:6px;font-size:20px;font-weight:750;letter-spacing:-.3px}
.box p{margin-top:8px;font-size:14px;line-height:1.5;color:var(--soft)}
.box .row2{display:flex;gap:8px;justify-content:center;margin-top:18px}
.box .row2 .btn{flex:1}
/* floating progress chip (app closed, queue running) */
.chipfloat{position:fixed;left:20px;bottom:20px;z-index:2147483000;display:flex;align-items:center;gap:8px;height:44px;padding:0 16px 0 8px;border-radius:999px;background:#0F1419;color:#fff;font-size:13.5px;font-weight:650;box-shadow:0 10px 30px rgba(0,0,0,.3);cursor:pointer;animation:rise .2s}
.chipfloat .snip-crab{width:32px;height:32px}
.chipfloat em{font-style:normal;color:#FF8A93;font-variant-numeric:tabular-nums}
/* followers mode: the fake follower check */
.mode{margin-right:auto;margin-left:6px}
.mode button{height:30px;padding:0 14px;font-size:13px}
.cats{display:flex;flex-direction:column;gap:6px}
.cat{position:relative;display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:10px;padding:9px 10px;border-radius:12px;border:1px solid var(--line);cursor:pointer;transition:border-color .12s,background .12s}
.cat:hover{background:var(--hover)}
.cat input{position:absolute;opacity:0;pointer-events:none}
.cat i{width:18px;height:18px;border-radius:6px;border:1.5px solid var(--line2);display:grid;place-items:center;transition:background .12s,border-color .12s}
.cat input:checked+i{background:var(--red);border-color:var(--red)}
.cat input:checked+i::after{content:"";width:9px;height:5px;border:2px solid #fff;border-top:0;border-right:0;transform:translateY(-1px) rotate(-45deg)}
.cat input:focus-visible+i{outline:2px solid var(--redline);outline-offset:2px}
.cat b{display:block;font-size:13.5px;font-weight:650;color:var(--ink)}
.cat small{display:block;margin-top:1px;font-size:11.5px;line-height:1.35;color:var(--muted)}
.cat em{font-style:normal;font-size:12.5px;font-weight:700;color:var(--muted);font-variant-numeric:tabular-nums}
.cat.on{border-color:var(--redline);background:var(--redsoft)}
.cat.on em{color:var(--red)}
.fpicks button em{min-width:24px;text-align:right}
.fside .fld{margin-top:12px}
.lv{display:flex}
.lv button{flex:1}
.fside .note b{color:var(--ink);font-weight:650}
.lvl{flex:none;display:inline-flex;align-items:center;height:20px;padding:0 7px;border-radius:6px;font-size:11px;font-weight:750;letter-spacing:.2px;white-space:nowrap}
.lvl.certain{color:#fff;background:var(--red)}
.lvl.likely{color:var(--red);box-shadow:inset 0 0 0 1px var(--redline)}
.chip.c-spam{color:#D6336C;background:rgba(214,51,108,.1)}
.chip.c-bot{color:#C77700;background:rgba(230,145,0,.12)}
.chip.c-bought{color:var(--red);background:var(--redsoft)}
.chip.c-ghost{color:var(--soft);background:var(--bg2);border:1px solid var(--line)}
.ov[data-theme="dark"] .chip.c-spam{color:#F06595}
.ov[data-theme="dark"] .chip.c-bot{color:#FFB547}
.why{display:flex;flex-wrap:wrap;gap:4px;margin-top:7px}
.why span{padding:2px 7px;border-radius:6px;background:var(--bg2);border:1px solid var(--line);font-size:11.5px;line-height:1.45;color:var(--soft)}
.st.warn b small{color:var(--red)}
@media (max-width:860px){.bd{grid-template-columns:1fr}.side{display:none}.stats{grid-template-columns:repeat(3,1fr)}}
@media (prefers-reduced-motion:reduce){.ov,.dlg,.box,.modal{animation:none}}`;
})(typeof self !== 'undefined' ? self : globalThis);
