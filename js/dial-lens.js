// Optional extras, each switched on and off by the player: Tap Dial and Digit Lens
(() => {
  const board=document.getElementById('board');
  document.getElementById('numpad').insertAdjacentHTML('afterend','<div id="extras"><button id="dialBtn"></button><button id="lensBtn"></button><span id="lensText" aria-live="polite"></span></div>');
  const dialBtn=document.getElementById('dialBtn'),lensBtn=document.getElementById('lensBtn'),text=document.getElementById('lensText');
  const dial=document.createElement('div');dial.id='dial';document.body.appendChild(dial);
  const close=()=>dial.classList.remove('open');
  const lensOn=()=>!!prefs.lens&&!state.practice;  // the lens rests during practice

  const base=renderAll;
  renderAll=function(){
    if(prefs.restoreMode&&!state.practice){state.numberFirst=!!prefs.beforeLens;state.activeDigit=null;prefs.restoreMode=false;savePrefs();}
    const lens=lensOn();
    if(lens)state.numberFirst=true;
    base();
    document.body.classList.toggle('dial-on',!!prefs.dial);
    document.body.classList.toggle('lens-on',lens);
    document.getElementById('numFirstBtn').hidden=lens;
    for(const [b,name,on] of [[dialBtn,'Tap Dial',prefs.dial],[lensBtn,'Digit Lens',prefs.lens]]){
      b.textContent=`${name}: ${on?'On':'Off'}`;b.classList.toggle('on',!!on);b.setAttribute('aria-pressed',!!on);
    }
    const d=state.activeDigit;
    text.textContent=lens?'Pick a number to light up the board.':prefs.dial?'Hold a digit to pencil it.':'';
    if(!lens||!d||state.paused||state.won)return;
    let n=0;
    board.querySelectorAll('.cell').forEach((c,i)=>{
      if(state.board[i])return;
      const can=getValidCandidatesForGrid(state.board,i).includes(d);
      c.classList.add(can?'lens-spot':'lens-out');n+=can;
    });
    text.textContent=`${d} can go in ${n} place${n===1?'':'s'}.`;
    if(!state.relaxed){state.relaxed=true;saveState();}  // a helped game sets no best time
  };

  function put(i,d,pencil){
    const mode=state.notesMode;state.selected=i;state.notesMode=pencil;
    inputNumber(d,i);state.notesMode=mode;renderAll();
  }
  function open(i){
    if(state.paused||state.gameOver||state.won||(state.board[i]&&state.board[i]===state.solution[i]))return close();
    const r=board.querySelectorAll('.cell')[i].getBoundingClientRect(),R=86,pad=R+28;
    const x=Math.min(Math.max(r.x+r.width/2,pad),innerWidth-pad),y=Math.min(Math.max(r.y+r.height/2,pad),innerHeight-pad);
    dial.innerHTML='';
    for(let d=1;d<=9;d++){
      const b=document.createElement('button'),a=(d-1)*2*Math.PI/9;let timer,held;
      b.textContent=d;b.style.left=x+R*Math.sin(a)+'px';b.style.top=y-R*Math.cos(a)+'px';b.disabled=isDigitComplete(d);
      if(state.notes[i].includes(d))b.className='on';
      b.onpointerdown=()=>{held=false;timer=setTimeout(()=>{held=true;put(i,d,true);b.classList.toggle('on',state.notes[i].includes(d))},450)};
      b.onpointerup=b.onpointerleave=()=>clearTimeout(timer);
      b.onclick=()=>{clearTimeout(timer);if(held){held=false;return}const pencil=state.notesMode;put(i,d,pencil);pencil&&!state.practice?.done?open(i):close()};
      dial.appendChild(b);
    }
    dial.classList.add('open');
  }
  dial.onclick=e=>{if(e.target===dial)close()};
  dial.oncontextmenu=e=>e.preventDefault();
  document.addEventListener('keydown',close);
  document.addEventListener('visibilitychange',close);
  let width=innerWidth;addEventListener('resize',()=>{if(innerWidth!==width){width=innerWidth;close()}});
  board.addEventListener('click',e=>{
    const c=e.target.closest('.cell');
    if(!prefs.dial||!c)return;
    e.stopPropagation();  // the dial replaces the usual tap, so nothing is placed by accident
    const i=[...board.querySelectorAll('.cell')].indexOf(c);
    state.selected=i;renderAll();open(i);
  },true);
  dialBtn.onclick=()=>{prefs.dial=!prefs.dial;savePrefs();close();renderAll()};
  lensBtn.onclick=()=>{
    prefs.lens=!prefs.lens;
    if(prefs.lens){
      if(!prefs.restoreMode)prefs.beforeLens=state.practice&&prefs.stash?JSON.parse(prefs.stash).numberFirst:state.numberFirst;
      prefs.restoreMode=false;
    }else prefs.restoreMode=true;
    state.activeDigit=null;savePrefs();renderAll();
  };
  renderAll();
})();
