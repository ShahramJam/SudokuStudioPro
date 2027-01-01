// Solve replay: record every change to the board, then play it back from the win screen
(() => {
  const box=document.createElement('div');box.id='replay';box.className='modal-backdrop';
  box.innerHTML='<div class="modal"><h3>Your solve, replayed</h3><div class="grid">'+'<div></div>'.repeat(81)+'</div><p id="replayText" aria-live="polite"></p><div style="display:flex;gap:8px;flex-wrap:wrap"><button id="replayAgain">Again</button><button id="replaySkip">Skip to end</button><button id="replayClose" class="primary">Close</button></div></div>';
  document.body.appendChild(box);
  const cells=[...box.querySelector('.grid').children],text=box.querySelector('#replayText');
  let timer;
  const MAX_LOG_MOVES=4000;
  function record(){
    const last=state.log?.moves.at(-1)?.[2]??0;
    const key=state.puzzle.join(''),clean=state.board.every((v,i)=>v===state.puzzle[i]);
    if(!state.log||state.log.key!==key||state.seconds<last||clean)
      state.log={key,seen:[...state.puzzle],moves:[],partial:!clean&&state.seconds>0};
    state.board.forEach((v,i)=>{
      if(v!==state.log.seen[i]){
        if(state.log.moves.length<MAX_LOG_MOVES)state.log.moves.push([i,v,state.seconds]);
        else state.log.partial=true;
        state.log.seen[i]=v;
      }
    });
  }
  onBeforeRender(record);
  function play(instant){
    clearTimeout(timer);
    const moves=state.log?.moves||[],gaps=moves.map((m,n)=>m[2]-(n?moves[n-1][2]:0)),longest=Math.max(1,...gaps);
    cells.forEach((c,i)=>{c.textContent=state.puzzle[i]||'';c.className=''});
    let k=0;
    const unmark=()=>cells.forEach(c=>c.classList.remove('now'));
    const apply=()=>{
      const [i,v,t]=moves[k++];unmark();cells[i].textContent=v||'';
      cells[i].className=!v?'now':v===state.solution[i]?'mine now':'bad now';
      text.textContent=`Move ${k} of ${moves.length}, at ${formatTime(t)}`;
    };
    const finish=()=>{
      clearTimeout(timer);while(k<moves.length)apply();unmark();
      const top=moves.map((m,n)=>[gaps[n],m[0],m[1]]).filter(([g,i,v])=>g>0&&v===state.solution[i]).sort((a,b)=>b[0]-a[0]);
      const stuck=[...new Map(top.map(([g,i])=>[i,g]))].slice(0,3);
      stuck.forEach(([i])=>cells[i].classList.add('stuck'));
      text.textContent=(!moves.length?'Nothing was recorded for this game.':stuck.length?`Longest pauses: ${stuck.map(([i,g])=>`${cellLabel(i)} (${formatTime(g)})`).join(', ')}`:`Solved in ${formatTime(state.seconds)}.`)+(state.log?.partial?' Recording began partway through.':'');
    };
    const step=()=>{
      if(!box.classList.contains('show'))return;
      if(k>=moves.length)return finish();
      apply();timer=setTimeout(step,90+600*(gaps[k]||0)/longest);
    };
    box.finish=finish;
    if(instant||matchMedia('(prefers-reduced-motion: reduce)').matches)finish();else step();
  }
  window.showReplay=()=>{box.classList.add('show');play(false)};
  box.querySelector('#replayAgain').onclick=()=>play(false);
  box.querySelector('#replaySkip').onclick=()=>box.finish();
  box.querySelector('#replayClose').onclick=()=>box.classList.remove('show');
  box.onclick=e=>{if(e.target===box)box.classList.remove('show')};
  record();
})();
