// Optional start screen: today's Daily, your current game and the technique path
(() => {
  const home=document.createElement('div');home.id='home';home.className='modal-backdrop';document.body.appendChild(home);
  document.getElementById('practiceBtn').insertAdjacentHTML('beforebegin','<button id="homeBtn">Home</button>');
  document.getElementById('lensText').insertAdjacentHTML('beforebegin','<button id="journeyBtn"></button>');
  const homeBtn=document.getElementById('homeBtn'),journeyBtn=document.getElementById('journeyBtn');
  function paint(){
    journeyBtn.textContent=`Journey Home: ${prefs.journey?'On':'Off'}`;journeyBtn.classList.toggle('on',!!prefs.journey);
    journeyBtn.setAttribute('aria-pressed',!!prefs.journey);homeBtn.hidden=!prefs.journey;
  }
  function show(){
    const today=getDailySeed().dateStr,names=Object.keys(PRACTICE),solved=prefs.solved||[],next=names.find(n=>!solved.includes(n)),now=(new Date().getDay()+6)%7;
    const holes=state.puzzle.filter(v=>!v).length,filled=state.board.filter((v,i)=>v&&!state.puzzle[i]).length;
    const streak=[dayKey(),dayKey(1)].includes(stats.lastDailyDate)?stats.dailyStreak:0;
    home.innerHTML=`<div class="modal journey" role="dialog" aria-modal="true" aria-label="Your journey">
      <div class="col"><h2>Your journey</h2><p>Daily streak: ${streak} day(s)</p>
        <div class="week">${['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map((d,k)=>`<div class="${k===now?'today':''}"><b>${d}</b><br>${DAILY_LEVELS[(k+1)%7]}</div>`).join('')}</div>
        <button class="primary" data-go="daily"${stats.lastDailyDate===today?' disabled':''}>${stats.lastDailyDate===today?'Today’s puzzle is done ✓':`Play today’s ${dailyLevel(today)} puzzle`}</button>
        <button data-go="resume">Continue ${state.practice?state.practice.name+' practice':state.difficulty} · ${formatTime(state.seconds)}${state.practice||!holes?'':` · ${Math.floor(100*filled/holes)}% filled`}</button></div>
      <div class="col"><h3>Technique path: ${solved.length} of ${names.length}</h3>
        <div class="path">${names.map((n,k)=>`<button data-go="${n}" class="${solved.includes(n)?'done':n===next?'next':''}"><span>${solved.includes(n)?'✓':k+1}</span>${n}</button>`).join('')}</div></div></div>`;
    showModal(home);
  }
  home.onclick=e=>{
    if(e.target===home)return closeModals();
    const go=e.target.closest('[data-go]')?.dataset.go;if(!go)return;
    closeModals();
    if(go==='resume')return;
    if(go!=='daily')return startPractice(go);
    if(state.practice)leavePractice();
    if(state.difficulty!=='Daily'||state.dailyDate!==getDailySeed().dateStr)okToDiscard(()=>startNewGame('Daily'));
  };
  homeBtn.onclick=show;
  journeyBtn.onclick=()=>{prefs.journey=!prefs.journey;savePrefs();paint();if(prefs.journey)show()};
  paint();if(prefs.journey)show();
})();

// Leaving practice for another puzzle restores the real game first, so okToDiscard can protect it
(() => {
  const discard=okToDiscard;
  okToDiscard=proceed=>{if(state.practice)leavePractice();discard(proceed)};
})();
