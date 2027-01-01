// Ghost race: your best solve, or a friend's sent as a code, runs alongside you
(() => {
  document.body.insertAdjacentHTML('beforeend','<div id="race" hidden><span id="raceText"></span><div class="track"><i></i><b></b></div></div>');
  document.getElementById('lensText').insertAdjacentHTML('beforebegin','<button id="ghostBtn"></button>');
  const bar=document.getElementById('race'),text=document.getElementById('raceText'),btn=document.getElementById('ghostBtn');
  const you=bar.querySelector('i'),mark=bar.querySelector('b'),LEVELS=['Easy','Medium','Hard','Expert','Extreme'];
  function bestFor(){
    const d=state.difficulty,best=stats.byDiff[d]?.best;
    if(!LEVELS.includes(d)||!best)return null;
    return prefs.ghosts?.[d]||Array.from({length:40},(_,k)=>Math.round(best*(k+1)/40));  // even pace for older bests
  }
  function myTimes(){
    const at={};
    (state.log?.moves||[]).forEach(([i,v,t])=>{if(v===state.solution[i])at[i]=t});
    const times=state.puzzle.flatMap((v,i)=>!v&&at[i]!==undefined?[at[i]]:[]);
    return !state.log?.partial&&times.length===state.puzzle.filter(v=>!v).length?times.sort((a,b)=>a-b):null;
  }
  let cachedDaily=null;
  function todayDailyKey(){
    const dateStr=getDailySeed().dateStr;
    if(state.difficulty==='Daily'&&state.dailyDate===dateStr&&state.puzzle.length===81){
      cachedDaily={dateStr,key:state.puzzle.join('')};
    }
    if(cachedDaily?.dateStr!==dateStr){
      cachedDaily={dateStr,key:generateSudoku('Daily').puzzle.join('')};
    }
    return cachedDaily.key;
  }
  function paint(){
    const key=state.puzzle.join('');
    if(state.ghost?.key!==key)state.ghost={key,times:bestFor()};
    const g=state.ghost,on=!state.practice&&!!(g.friend||prefs.ghost);
    btn.textContent=`Ghost Race: ${prefs.ghost?'On':'Off'}`;btn.classList.toggle('on',!!prefs.ghost);btn.setAttribute('aria-pressed',!!prefs.ghost);
    if(state.won&&state.newBest&&!g.saved&&LEVELS.includes(state.difficulty)){
      const times=myTimes();
      if(times){(prefs.ghosts||={})[state.difficulty]=times;g.saved=true;savePrefs();}
    }
    bar.hidden=!on;document.body.classList.toggle('racing',on);
    if(!on)return;
    const blanks=state.puzzle.filter(v=>!v).length,mine=state.board.filter((v,i)=>!state.puzzle[i]&&v===state.solution[i]).length;
    you.style.width=(blanks?mine/blanks*100:100)+'%';mark.hidden=!g.times;
    if(!g.times){text.textContent='No ghost yet. Win a game to record one.';return}
    const theirs=Math.round(g.times.filter(t=>t<=state.seconds).length/g.times.length*blanks),gap=g.times.at(-1)-state.seconds;
    mark.style.left=(blanks?theirs/blanks*100:100)+'%';
    text.textContent=!state.won?`You ${mine} · ${g.friend?'Friend':'Best'} ghost ${theirs} of ${blanks}`
      :(gap>0?`You beat the ghost by ${formatTime(gap)}`:gap<0?`The ghost won by ${formatTime(-gap)}`:'A dead heat!')+(Object.keys(state.hintLog||{}).length?' (with hints)':'');
  }
  onAfterRender(paint);
  setInterval(()=>{if(!document.hidden&&!state.paused&&!state.won&&!state.gameOver)paint()},500);
  window.sendGhost=()=>{
    const times=myTimes();
    if(!times)return ask('This game was not recorded from the start, so there is no ghost to send.');
    const code=`G1.${state.puzzle.join('')}.${times.map((t,k)=>(t-(times[k-1]||0)).toString(36)).join('-')}`;
    const manual=()=>ask('Copy this code and send it to a friend:',{copy:code});
    navigator.clipboard?.writeText(code).then(()=>ask('Ghost code copied. A friend pastes it into Import / Export.'),manual)??manual();
  };
  function race(code){
    const m=code.match(/^G1\.([0-9]{81})\.([0-9a-z]+(?:-[0-9a-z]+)*)$/),arr=m?[...m[1]].map(Number):[];
    let t=0;const times=m?m[2].split('-').map(d=>t+=parseInt(d,36)):[];
    let good=!!m&&times.length===arr.filter(v=>!v).length&&arr.every((v,i)=>!v||getValidCandidatesForGrid(arr.map((x,k)=>k===i?0:x),i).includes(v));
    if(good)try{solveDeadline=Date.now()+8000;good=countSolutions([...arr],2)===1}catch{good=false}finally{solveDeadline=Infinity}
    if(!good)return ask('That ghost code is incomplete or damaged. Ask for it again.');
    okToDiscard(()=>{
      closeModals();
      const isTodayDaily = todayDailyKey() === m[1];
      const hasDailyRun = prefs.dailyRun?.date === getDailySeed().dateStr;
      if (isTodayDaily && !hasDailyRun) startNewGame('Daily');
      else startNewGame('Custom', arr);
      state.ghost={key:m[1],times,friend:true};saveState();renderAll();
    });
  }
  document.addEventListener('click',e=>{
    if(e.target.id!=='loadImportBtn')return;
    const code=document.getElementById('importArea').value.replace(/\s/g,'');
    if(code.startsWith('G1.')){e.stopPropagation();race(code)}
  },true);
  btn.onclick=()=>{prefs.ghost=!prefs.ghost;savePrefs();paint()};
  paint();
})();
