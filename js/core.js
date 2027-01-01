const STORAGE_KEY = 'sudoku_studio_pro_state_v1';
  const STATS_KEY = 'sudoku_studio_pro_stats_v1';
  const PREFS_KEY = 'sudoku_studio_pro_prefs_v1';
  const STASH_KEY = 'sudoku_studio_pro_stash_v1';
  const VALID_THEMES = ['light', 'dark', 'sepia', 'contrast', 'colorblind', 'forest', 'ocean'];
  const DIFF_LIST = ['Easy', 'Medium', 'Hard', 'Expert', 'Extreme', 'Daily'];
  
  const DIFF_HOLES = { Easy: 36, Medium: 46, Hard: 54, Expert: 54, Extreme: 56, Daily: 47 };
  
  const PEERS = Array.from({ length: 81 }, (_, idx) => {
    const peers = new Set();
    const r = Math.floor(idx / 9), c = idx % 9;
    const br = Math.floor(r / 3) * 3, bc = Math.floor(c / 3) * 3;
    for (let i = 0; i < 9; i++) {
      peers.add(r * 9 + i);
      peers.add(i * 9 + c);
      peers.add((br + Math.floor(i / 3)) * 9 + (bc + (i % 3)));
    }
    peers.delete(idx);
    return [...peers];
  });
  const PEER_SETS = PEERS.map(list => new Set(list));
  function getPeers(idx) {
    return PEERS[idx];
  }
  
  const beforeRenderHooks = [];
  const afterRenderHooks = [];
  function onBeforeRender(fn) { beforeRenderHooks.push(fn); }
  function onAfterRender(fn) { afterRenderHooks.push(fn); }
  
  let state = {
    difficulty: 'Medium',
    puzzle: [],
    solution: [],
    board: [],
    notes: [],
    history: [],
    selected: 0,
    notesMode: false,
    numberFirst: false,
    activeDigit: null,
    mistakes: 0,
    mistakeLimitOn: true,
    seconds: 0,
    paused: false,
    gameOver: false,
    won: false,
    currentHint: null
  };
  
  const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
  
  // Light or dark to start with, matching the hosting page or the device
  function autoTheme() {
    const host = document.documentElement.getAttribute('data-theme');
    return (host ? host === 'dark' : darkQuery.matches) ? 'dark' : 'light';
  }
  
  let prefs = {
    theme: 'auto',
    font: 'normal'
  };
  
  let stats = {
    dailyStreak: 0,
    lastDailyDate: '',
    byDiff: {}
  };
  ['Easy','Medium','Hard','Expert','Extreme','Daily'].forEach(d => {
    stats.byDiff[d] = { played: 0, won: 0, best: null, totalTime: 0 };
  });
  
  // --- Digit Count Helper ---
  function getDigitPlacedCount(digit) {
    let count = 0;
    for (let i = 0; i < 81; i++) {
      if (state.board[i] === digit && state.solution[i] === digit) count++;
    }
    return count;
  }
  
  function isDigitComplete(digit) {
    return getDigitPlacedCount(digit) >= 9;
  }
  
  // --- Seeded PRNG for Daily Challenge ---
  function mulberry32(a) {
    return function() {
      let t = a += 0x6D2B79F5;
      t = Math.imul(t ^ t >>> 15, t | 1);
      t ^= t + Math.imul(t ^ t >>> 7, t | 61);
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function getDailySeed() {
    const now = new Date();
    const str = `${now.getFullYear()}-${now.getMonth()+1}-${now.getDate()}`;
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return { seed: h >>> 0, dateStr: str };
  }
  
  // --- Sudoku Generator & Solver ---
  function generateOnce(diff, rng = Math.random) {
    
    const grid = Array(81).fill(0);
  
    function isSafe(g, idx, num) {
      const r = Math.floor(idx / 9), c = idx % 9;
      const br = Math.floor(r / 3) * 3, bc = Math.floor(c / 3) * 3;
      for (let i = 0; i < 9; i++) {
        if (g[r * 9 + i] === num) return false;
        if (g[i * 9 + c] === num) return false;
        const boxIdx = (br + Math.floor(i / 3)) * 9 + (bc + (i % 3));
        if (g[boxIdx] === num) return false;
      }
      return true;
    }
  
    function fillGrid(idx) {
      if (idx === 81) return true;
      const nums = [1,2,3,4,5,6,7,8,9];
      for (let i = nums.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [nums[i], nums[j]] = [nums[j], nums[i]];
      }
      for (const n of nums) {
        if (isSafe(grid, idx, n)) {
          grid[idx] = n;
          if (fillGrid(idx + 1)) return true;
          grid[idx] = 0;
        }
      }
      return false;
    }
  
    fillGrid(0);
    const solution = [...grid];
    const puzzle = [...grid];
  
    const indices = Array.from({ length: 81 }, (_, i) => i);
    for (let i = indices.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [indices[i], indices[j]] = [indices[j], indices[i]];
    }
  
    let removed = 0;
    const target = DIFF_HOLES[diff] || 43;
    for (const idx of indices) {
      if (removed >= target) break;
      const backup = puzzle[idx];
      puzzle[idx] = 0;
      if (countSolutions([...puzzle], 2) === 1) {
        removed++;
      } else {
        puzzle[idx] = backup;
      }
    }
    return { puzzle, solution };
  }
  
  // --- Difficulty grading by required technique ---
  // 1 singles, 2 pairs and box logic, 3 triples, 4 fish and wings, 5 beyond the hint engine
  const DIFF_TIERS = { Easy: [1, 1], Medium: [1, 1], Hard: [2, 2], Expert: [3, 4], Extreme: [5, 5] };
  
  function ratePuzzle(puzzle, solution) {
    const saved = { board: state.board, notes: state.notes, solution: state.solution };
    let tier = 1;
    try {
      state.board = [...puzzle];
      state.solution = solution;
      state.notes = puzzle.map((v, i) => v ? [] : getValidCandidatesForGrid(puzzle, i));
      while (tier < 5 && state.board.includes(0)) {
        const h = findLogicHint();
        const t = /Single/.test(h.technique) ? 1
          : /Solution Reveal/.test(h.technique) ? 5
          : /Wing|Chain|AIC|Swordfish|Skyscraper|Kite|Coloring/.test(h.technique) ? 4
          : /(Naked|Hidden) Triple/.test(h.technique) ? 3 : 2;
        tier = Math.max(tier, t);
        if (h.type === 'place') {
          state.board[h.cell] = h.digit;
          state.notes[h.cell] = [];
        } else {
          h.elimCells.forEach(i => state.notes[i] = state.notes[i].filter(n => !h.digits.includes(n)));
        }
      }
    } finally {
      Object.assign(state, saved);
    }
    return tier;
  }
  
  // Daily: harder through the week (Sunday first). One seeded generator and a fixed
  // number of attempts, never a time limit, so everyone gets the same puzzle
  const DAILY_LEVELS = ['Expert', 'Easy', 'Medium', 'Medium', 'Hard', 'Hard', 'Expert'];
  const dailyLevel = day => DAILY_LEVELS[new Date(...day.split('-').map((n, i) => n - (i === 1))).getDay()];
  function generateDaily() {
    const { seed, dateStr } = getDailySeed(), rng = mulberry32(seed), level = dailyLevel(dateStr), [low, high] = DIFF_TIERS[level];
    let best, bestGap = Infinity;
    for (let k = 0; k < 60 && bestGap; k++) {
      const g = generateOnce(level, rng), t = ratePuzzle(g.puzzle, g.solution);
      const gap = t < low ? low - t : t > high ? t - high : 0;
      if (t < 5 && gap < bestGap) { best = g; bestGap = gap; }
    }
    return best || generateOnce(level, rng);
  }
  
  // Generate until the grade matches; keep the closest if time runs out
  function generateSudoku(diff) {
    const want = DIFF_TIERS[diff];
    if (diff === 'Daily') return generateDaily();
    if (!want) return generateOnce(diff);
    let best, bestGap = Infinity;
    const start = Date.now();
    while (bestGap > 0 && Date.now() - start < (diff === 'Extreme' ? 15000 : 2500)) {
      const gen = generateOnce(diff);
      const tier = ratePuzzle(gen.puzzle, gen.solution);
      const gap = Math.max(want[0] - tier, tier - want[1], 0);
      if (gap < bestGap) { best = gen; bestGap = gap; }
    }
    return best;
  }
  
  let solveDeadline = Infinity;
  function countSolutions(g, limit) {
    if (Date.now() > solveDeadline) throw new Error('slow');
    let emptyIdx = -1;
    let minOpts = 10;
    let bestOpts = [];
  
    for (let i = 0; i < 81; i++) {
      if (g[i] === 0) {
        const opts = getValidCandidatesForGrid(g, i);
        if (opts.length === 0) return 0;
        if (opts.length < minOpts) {
          minOpts = opts.length;
          bestOpts = opts;
          emptyIdx = i;
          if (minOpts === 1) break;
        }
      }
    }
    if (emptyIdx === -1) return 1;
    let count = 0;
    for (const n of bestOpts) {
      g[emptyIdx] = n;
      count += countSolutions(g, limit - count);
      if (count >= limit) break;
    }
    g[emptyIdx] = 0;
    return count;
  }
  
  function getValidCandidatesForGrid(g, idx) {
    const used = new Set();
    const r = Math.floor(idx / 9), c = idx % 9;
    const br = Math.floor(r / 3) * 3, bc = Math.floor(c / 3) * 3;
    for (let i = 0; i < 9; i++) {
      used.add(g[r * 9 + i]);
      used.add(g[i * 9 + c]);
      used.add(g[(br + Math.floor(i / 3)) * 9 + (bc + (i % 3))]);
    }
    const res = [];
    for (let n = 1; n <= 9; n++) if (!used.has(n)) res.push(n);
    return res;
  }
  
  // --- Advanced Logic Hint Engine ---
  function getEffectiveCandidates() {
    return state.board.map((val, idx) => {
      if (val !== 0) return [];
      const legal = getValidCandidatesForGrid(state.board, idx);
      if (state.notes[idx] && state.notes[idx].length > 0) {
        const filtered = state.notes[idx].filter(n => legal.includes(n));
        return filtered.includes(state.solution[idx]) ? filtered : legal;
      }
      return legal;
    });
  }
  
  function getHouses() {
    const houses = [];
    for (let r = 0; r < 9; r++) {
      houses.push({ name: `Row ${r + 1}`, type: 'row', id: r, cells: Array.from({ length: 9 }, (_, c) => r * 9 + c) });
    }
    for (let c = 0; c < 9; c++) {
      houses.push({ name: `Column ${c + 1}`, type: 'col', id: c, cells: Array.from({ length: 9 }, (_, r) => r * 9 + c) });
    }
    for (let b = 0; b < 9; b++) {
      const br = Math.floor(b / 3) * 3, bc = (b % 3) * 3;
      const cells = [];
      for (let i = 0; i < 9; i++) cells.push((br + Math.floor(i / 3)) * 9 + (bc + (i % 3)));
      houses.push({ name: `Box ${b + 1}`, type: 'box', id: b, cells });
    }
    return houses;
  }
  
  function cellLabel(idx) {
    return `R${Math.floor(idx / 9) + 1}C${(idx % 9) + 1}`;
  }
  
  // --- Advanced patterns ---
  function combos(arr, k) {
    if (k === 0) return [[]];
    return arr.flatMap((v, i) => combos(arr.slice(i + 1), k - 1).map(rest => [v, ...rest]));
  }
  
  function elimHint(technique, focusCells, elimCells, digits, why) {
    return {
      type: 'eliminate', technique, focusCells, elimCells, digits,
      desc: `${why} Eliminate {${digits.join(', ')}} from ${elimCells.map(cellLabel).join(', ')}.`
    };
  }
  
  // Box-Line Reduction: a digit's spots in a row/column all sit in one box
  function findClaiming(cands, houses) {
    for (const line of houses.filter(h => h.type !== 'box')) {
      for (let d = 1; d <= 9; d++) {
        const spots = line.cells.filter(i => cands[i].includes(d));
        if (spots.length < 2 || spots.length > 3) continue;
        const box = houses.find(h => h.type === 'box' && spots.every(i => h.cells.includes(i)));
        if (!box) continue;
        const elims = box.cells.filter(i => !spots.includes(i) && cands[i].includes(d));
        if (elims.length) return elimHint('Box-Line Reduction', spots, elims, [d],
          `In ${line.name}, every ${d} lies inside ${box.name}.`);
      }
    }
    return null;
  }
  
  // Naked or Hidden subsets (pairs, triples)
  function findSubset(cands, houses, size, hidden) {
    const word = size === 2 ? 'Pair' : 'Triple';
    for (const h of houses) {
      if (hidden) {
        const spotsOf = d => h.cells.filter(i => cands[i].includes(d));
        const open = [1,2,3,4,5,6,7,8,9].filter(d => {
          const n = spotsOf(d).length;
          return n >= 2 && n <= size;
        });
        for (const set of combos(open, size)) {
          const cells = [...new Set(set.flatMap(spotsOf))];
          if (cells.length !== size) continue;
          const elims = cells.filter(i => cands[i].some(d => !set.includes(d)));
          if (!elims.length) continue;
          const extra = [...new Set(elims.flatMap(i => cands[i]))].filter(d => !set.includes(d)).sort();
          return { ...elimHint(`Hidden ${word}`, cells, elims, extra,
            `In ${h.name}, digits {${set.join(', ')}} can only go in ${cells.map(cellLabel).join(', ')}.`), keep: set };
        }
      } else {
        const open = h.cells.filter(i => cands[i].length >= 2 && cands[i].length <= size);
        for (const cells of combos(open, size)) {
          const set = [...new Set(cells.flatMap(i => cands[i]))].sort();
          if (set.length !== size) continue;
          const elims = h.cells.filter(i => !cells.includes(i) && cands[i].some(d => set.includes(d)));
          if (elims.length) return elimHint(`Naked ${word}`, cells, elims, set,
            `${cells.map(cellLabel).join(', ')} hold only {${set.join(', ')}} between them in ${h.name}.`);
        }
      }
    }
    return null;
  }
  
  // X-Wing (size 2) and Swordfish (size 3)
  function findFish(cands, size) {
    const nine = [0,1,2,3,4,5,6,7,8];
    for (let d = 1; d <= 9; d++) {
      for (const byRow of [true, false]) {
        const at = (line, pos) => byRow ? line * 9 + pos : pos * 9 + line;
        const posOf = line => nine.filter(p => cands[at(line, p)].includes(d));
        const lines = nine.filter(l => posOf(l).length >= 2 && posOf(l).length <= size);
        for (const base of combos(lines, size)) {
          const cover = [...new Set(base.flatMap(posOf))];
          if (cover.length !== size) continue;
          const elims = nine.filter(l => !base.includes(l))
            .flatMap(l => cover.map(p => at(l, p)))
            .filter(i => cands[i].includes(d));
          if (!elims.length) continue;
          const focus = base.flatMap(l => posOf(l).map(p => at(l, p)));
          const names = (kind, ids) => `${kind}${ids.map(n => n + 1).join(', ')}`;
          return elimHint(size === 2 ? 'X-Wing' : 'Swordfish', focus, elims, [d],
            `In ${names(byRow ? 'rows ' : 'columns ', base)}, digit ${d} is confined to ${names(byRow ? 'columns ' : 'rows ', cover.sort())}.`);
        }
      }
    }
    return null;
  }
  
  // XY-Wing: pivot {x,y} with pincers {x,z} and {y,z}
  function findXYWing(cands) {
    for (let p = 0; p < 81; p++) {
      if (cands[p].length !== 2) continue;
      const wings = PEERS[p].filter(i => cands[i].length === 2);
      for (const [a, b] of combos(wings, 2)) {
        const z = cands[a].find(d => cands[b].includes(d) && !cands[p].includes(d));
        if (!z) continue;
        const x = cands[a].find(d => d !== z), y = cands[b].find(d => d !== z);
        if (x === y || !cands[p].includes(x) || !cands[p].includes(y)) continue;
        const seesB = PEER_SETS[b];
        const elims = PEERS[a].filter(i => i !== p && i !== b && seesB.has(i) && cands[i].includes(z));
        if (elims.length) return { ...elimHint('XY-Wing', [p, a, b], elims, [z],
          `Pivot ${cellLabel(p)} forces ${z} into either ${cellLabel(a)} or ${cellLabel(b)}.`), keep: [x, y, z] };
      }
    }
    return null;
  }
  
  // Strong-link techniques: each link has exactly two candidate positions in its house.
  function findSkyscraper(cands) {
    for (let d=1; d<=9; d++) for (const byRow of [true,false]) {
      const at=(line,pos)=>byRow ? line*9+pos : pos*9+line;
      const lines=[];
      for(let line=0;line<9;line++) {
        const spots=Array.from({length:9},(_,p)=>p).filter(p=>cands[at(line,p)].includes(d));
        if(spots.length===2) lines.push({line,spots});
      }
      for(const [a,b] of combos(lines,2)) {
        const shared=a.spots.filter(p=>b.spots.includes(p));
        if(shared.length!==1) continue;
        const endA=at(a.line,a.spots.find(p=>p!==shared[0]));
        const endB=at(b.line,b.spots.find(p=>p!==shared[0]));
        const elims=PEERS[endA].filter(i=>i!==endB && PEER_SETS[endB].has(i) && cands[i].includes(d));
        if(elims.length) return elimHint('Skyscraper', [at(a.line,shared[0]),at(b.line,shared[0]),endA,endB],elims,[d],
          `Two strong links for ${d} share ${byRow?'a column':'a row'}. At least one of ${cellLabel(endA)} or ${cellLabel(endB)} must be ${d}.`);
      }
    }
    return null;
  }
  function findTwoStringKite(cands) {
    for(let d=1;d<=9;d++) {
      for(let r=0;r<9;r++) {
        const row=Array.from({length:9},(_,c)=>r*9+c).filter(i=>cands[i].includes(d));
        if(row.length!==2) continue;
        for(let c=0;c<9;c++) {
          const col=Array.from({length:9},(_,rr)=>rr*9+c).filter(i=>cands[i].includes(d));
          if(col.length!==2) continue;
          for(const a of row) for(const b of col) {
            if(a===b || Math.floor(a/27)!==Math.floor(b/27) || Math.floor(a%9/3)!==Math.floor(b%9/3)) continue;
            const endA=row.find(i=>i!==a), endB=col.find(i=>i!==b);
            if(endA===endB) continue;
            const elims=PEERS[endA].filter(i=>i!==endB && PEER_SETS[endB].has(i) && cands[i].includes(d));
            if(elims.length) return elimHint('Two-String Kite',[a,b,endA,endB],elims,[d],
              `The row and column strong links for ${d} connect through one box. At least one of ${cellLabel(endA)} and ${cellLabel(endB)} is ${d}.`);
          }
        }
      }
    }
    return null;
  }
  function findSimpleColoring(cands,houses) {
    for(let d=1;d<=9;d++) {
      const graph=Array.from({length:81},()=>new Set());
      for(const h of houses) {
        const spots=h.cells.filter(i=>cands[i].includes(d));
        if(spots.length===2) {graph[spots[0]].add(spots[1]);graph[spots[1]].add(spots[0]);}
      }
      const seen=new Set();
      for(let start=0;start<81;start++) {
        if(!graph[start].size || seen.has(start)) continue;
        const colors=new Map([[start,0]]), queue=[start];seen.add(start);
        while(queue.length) {
          const v=queue.shift();
          for(const n of graph[v]) if(!colors.has(n)) {colors.set(n,1-colors.get(v));seen.add(n);queue.push(n);}
        }
        if(colors.size<3) continue;
        for(const color of [0,1]) {
          const group=[...colors].filter(([i,k])=>k===color).map(([i])=>i);
          if(group.some((i,x)=>group.slice(x+1).some(j=>PEER_SETS[i].has(j)))) {
            const elims=group.filter(i=>cands[i].includes(d));
            if(elims.length) return elimHint('Simple Coloring (Contradiction)',[...colors.keys()],elims,[d],
              `Two same-colored ${d} candidates see each other, so that color must be false.`);
          }
        }
        const a=[...colors].filter(([i,k])=>k===0).map(([i])=>i);
        const b=[...colors].filter(([i,k])=>k===1).map(([i])=>i);
        const elims=[];
        for(let i=0;i<81;i++) if(cands[i].includes(d) && !colors.has(i)) {
          const peers=PEER_SETS[i];
          if(a.some(x=>peers.has(x)) && b.some(x=>peers.has(x))) elims.push(i);
        }
        if(elims.length) return elimHint('Simple Coloring (Trap)',[...colors.keys()],elims,[d],
          `Each eliminated ${d} candidate sees both alternating colors, one of which must be true.`);
      }
    }
    return null;
  }
  // XY-Chain: successive bivalue cells pass a forced truth along shared peer candidates.
  function findXYChain(cands) {
    const cells=Array.from({length:81},(_,i)=>i).filter(i=>cands[i].length===2);
    const maxLength=9, maxVisits=90000;
    let visits=0;
    for(const start of cells) {
      if(visits>=maxVisits) break;
      for(const target of cands[start]) {
        const outgoing=cands[start].find(d=>d!==target);
        function walk(current, digit, path) {
          if(++visits>maxVisits) return null;
          if(path.length>=3 && digit===target && current!==start) {
            const end=current;
            const elims=PEERS[start].filter(i=>i!==end && !path.includes(i) && PEER_SETS[end].has(i) && cands[i].includes(target));
            if(elims.length) return elimHint('XY-Chain',path,elims,[target],
              `Bivalue chain ${path.map(cellLabel).join(' → ')} forces ${target} at one of its endpoints. Any cell seeing both endpoints cannot contain ${target}.`);
          }
          if(path.length>=maxLength || visits>=maxVisits) return null;
          for(const next of cells) {
            if(path.includes(next) || !PEER_SETS[current].has(next) || !cands[next].includes(digit)) continue;
            const nextDigit=cands[next].find(d=>d!==digit);
            const result=walk(next,nextDigit,[...path,next]);
            if(result) return result;
          }
          return null;
        }
        const result=walk(start,outgoing,[start]);
        if(result) return result;
      }
    }
    return null;
  }
  // W-Wing: matching bivalue endpoints, linked by a conjugate pair of one digit.
  function findWWing(cands,houses) {
    const cells=Array.from({length:81},(_,i)=>i).filter(i=>cands[i].length===2);
    for(const [a,b] of combos(cells,2)) {
      if(PEER_SETS[a].has(b) || cands[a][0]!==cands[b][0] || cands[a][1]!==cands[b][1]) continue;
      for(const linkDigit of cands[a]) {
        const eliminateDigit=cands[a].find(d=>d!==linkDigit);
        for(const house of houses) {
          const spots=house.cells.filter(i=>cands[i].includes(linkDigit));
          if(spots.length!==2) continue;
          const [x,y]=spots;
          if(x===a || x===b || y===a || y===b) continue;
          if(!((PEER_SETS[a].has(x)&&PEER_SETS[b].has(y)) || (PEER_SETS[a].has(y)&&PEER_SETS[b].has(x)))) continue;
          const elims=PEERS[a].filter(i=>i!==b && PEER_SETS[b].has(i) && cands[i].includes(eliminateDigit));
          if(elims.length) return elimHint('W-Wing',[a,b,x,y],elims,[eliminateDigit],
            `${cellLabel(a)} and ${cellLabel(b)} both contain {${cands[a].join(', ')}}. The strong link for ${linkDigit} in ${house.name} forces ${eliminateDigit} into at least one wing, removing it from cells seeing both.`);
        }
      }
    }
    return null;
  }
  // Alternating Inference Chain (AIC), type 1: strong/weak links alternate.
  // Strong links: bivalue cells or conjugate candidate pairs in a house.
  // Weak links: mutually exclusive candidates in a cell or among peers.
  function findAIC(cands, houses) {
    const nodes=[], idByKey=new Map();
    for(let i=0;i<81;i++) for(const d of cands[i]) {
      idByKey.set(`${i}:${d}`,nodes.length);
      nodes.push({cell:i,digit:d});
    }
    const strong=Array.from({length:nodes.length},()=>new Set());
    const weak=Array.from({length:nodes.length},()=>new Set());
    const connect=(graph,a,b)=>{if(a===undefined||b===undefined||a===b)return;graph[a].add(b);graph[b].add(a);};
    for(let i=0;i<81;i++) {
      const ds=cands[i];
      for(const [a,b] of combos(ds,2)) connect(weak,idByKey.get(`${i}:${a}`),idByKey.get(`${i}:${b}`));
      if(ds.length===2) connect(strong,idByKey.get(`${i}:${ds[0]}`),idByKey.get(`${i}:${ds[1]}`));
    }
    for(const h of houses) for(let d=1;d<=9;d++) {
      const spots=h.cells.filter(i=>cands[i].includes(d));
      for(const [a,b] of combos(spots,2)) connect(weak,idByKey.get(`${a}:${d}`),idByKey.get(`${b}:${d}`));
      if(spots.length===2) connect(strong,idByKey.get(`${spots[0]}:${d}`),idByKey.get(`${spots[1]}:${d}`));
    }
    // Bound exploration to keep hints responsive even on candidate-dense boards.
    let visits=0;
    const maxVisits=90000, maxEdges=7;
    for(let start=0;start<nodes.length && visits<maxVisits;start++) {
      if(!strong[start].size) continue;
      const first=nodes[start];
      const path=[start], used=new Set(path);
      function dfs(cur,needStrong,edges) {
        if(++visits>maxVisits) return null;
        if(edges>=3 && !needStrong) {
          const end=nodes[cur];
          if(end.digit!==first.digit) {
            const pathCells=[...new Set(path.map(id=>nodes[id].cell))];
            const chain=path.map(id=>`${cellLabel(nodes[id].cell)}(${nodes[id].digit})`).join(' → ');
            if(end.cell===first.cell) {
              const extras=cands[first.cell].filter(d=>d!==first.digit && d!==end.digit);
              if(extras.length) return elimHint('AIC (Type 2: Same Cell)',pathCells,[first.cell],extras,
                `Alternating chain ${chain} proves that ${cellLabel(first.cell)} contains either ${first.digit} or ${end.digit}.`);
            } else if(PEER_SETS[first.cell].has(end.cell)) {
              // Either endpoint is true. Therefore the other endpoint's digit
              // cannot appear in its peer cell. Never eliminate a chain node.
              const choices=[
                {cell:first.cell,digit:end.digit},
                {cell:end.cell,digit:first.digit}
              ];
              for(const choice of choices) {
                if(cands[choice.cell].includes(choice.digit) &&
                   !path.some(id=>nodes[id].cell===choice.cell && nodes[id].digit===choice.digit)) {
                  return elimHint('AIC (Type 2: Peer Cells)',pathCells,[choice.cell],[choice.digit],
                    `Alternating chain ${chain} proves at least one endpoint is true. Since the endpoint cells see each other, ${choice.digit} cannot remain in ${cellLabel(choice.cell)}.`);
                }
              }
            }
          }
          if(end.digit===first.digit && end.cell!==first.cell && !PEER_SETS[first.cell].has(end.cell)) {
            const pathCells=[...new Set(path.map(id=>nodes[id].cell))];
            const elims=PEERS[first.cell].filter(i=>PEER_SETS[end.cell].has(i) && !pathCells.includes(i) && cands[i].includes(first.digit));
            if(elims.length) {
              const chain=path.map(id=>`${cellLabel(nodes[id].cell)}(${nodes[id].digit})`).join(' → ');
              return elimHint('AIC (Type 1)',pathCells,elims,[first.digit],
                `Alternating strong and weak links: ${chain}. At least one endpoint contains ${first.digit}, so cells seeing both endpoints cannot.`);
            }
          }
        }
        if(edges>=maxEdges || visits>=maxVisits) return null;
        const neighbors=needStrong?strong[cur]:weak[cur];
        for(const next of neighbors) {
          if(used.has(next)) continue;
          used.add(next);path.push(next);
          const result=dfs(next,!needStrong,edges+1);
          if(result) return result;
          path.pop();used.delete(next);
        }
        return null;
      }
      const result=dfs(start,true,0);
      if(result) return result;
    }
    return null;
  }
  function findLogicHint() {
    const bad = state.board.findIndex((v, i) => v !== 0 && v !== state.solution[i]);
    if (bad !== -1) {
      return { type: 'fix', technique: 'Fix a Mistake', cell: bad, focusCells: [bad], elimCells: [],
        desc: `The ${state.board[bad]} in ${cellLabel(bad)} is wrong. Apply Step to erase it.` };
    }
    const cands = getEffectiveCandidates();
    const houses = getHouses();
  
    // 1. Naked Single
    for (let i = 0; i < 81; i++) {
      if (state.board[i] === 0 && cands[i].length === 1) {
        const digit = cands[i][0];
        return {
          type: 'place',
          technique: 'Naked Single',
          cell: i,
          digit,
          elimCells: [],
          desc: `Cell ${cellLabel(i)} only has one valid candidate left: ${digit}.`
        };
      }
    }
  
    // 2. Hidden Single
    for (const h of houses) {
      for (let d = 1; d <= 9; d++) {
        const spots = h.cells.filter(idx => state.board[idx] === 0 && cands[idx].includes(d));
        if (spots.length === 1) {
          return {
            type: 'place',
            technique: 'Hidden Single',
            cell: spots[0],
            digit: d,
            elimCells: [],
            desc: `In ${h.name}, the digit ${d} can only go into ${cellLabel(spots[0])}.`
          };
        }
      }
    }
  
    // 3. Pointing Pair / Triple
    for (let b = 0; b < 9; b++) {
      const boxHouse = houses.find(h => h.type === 'box' && h.id === b);
      for (let d = 1; d <= 9; d++) {
        const spots = boxHouse.cells.filter(idx => state.board[idx] === 0 && cands[idx].includes(d));
        if (spots.length >= 2 && spots.length <= 3) {
          const rows = new Set(spots.map(i => Math.floor(i / 9)));
          const cols = new Set(spots.map(i => i % 9));
          if (rows.size === 1) {
            const r = [...rows][0];
            const elims = [];
            for (let c = 0; c < 9; c++) {
              const idx = r * 9 + c;
              if (!spots.includes(idx) && state.board[idx] === 0 && cands[idx].includes(d)) {
                elims.push(idx);
              }
            }
            if (elims.length > 0) {
              return {
                type: 'eliminate',
                technique: 'Pointing Pair/Triple',
                focusCells: spots,
                elimCells: elims,
                digits: [d],
                desc: `In Box ${b + 1}, all candidates for ${d} (${spots.map(cellLabel).join(', ')}) are locked in Row ${r + 1}. Eliminate ${d} from ${elims.map(cellLabel).join(', ')}.`
              };
            }
          }
          if (cols.size === 1) {
            const c = [...cols][0];
            const elims = [];
            for (let r = 0; r < 9; r++) {
              const idx = r * 9 + c;
              if (!spots.includes(idx) && state.board[idx] === 0 && cands[idx].includes(d)) {
                elims.push(idx);
              }
            }
            if (elims.length > 0) {
              return {
                type: 'eliminate',
                technique: 'Pointing Pair/Triple',
                focusCells: spots,
                elimCells: elims,
                digits: [d],
                desc: `In Box ${b + 1}, all candidates for ${d} (${spots.map(cellLabel).join(', ')}) are locked in Column ${c + 1}. Eliminate ${d} from ${elims.map(cellLabel).join(', ')}.`
              };
            }
          }
        }
      }
    }
  
    // 4. Naked Pair
    for (const h of houses) {
      const pairCells = h.cells.filter(idx => state.board[idx] === 0 && cands[idx].length === 2);
      for (let i = 0; i < pairCells.length; i++) {
        for (let j = i + 1; j < pairCells.length; j++) {
          const c1 = pairCells[i], c2 = pairCells[j];
          if (cands[c1][0] === cands[c2][0] && cands[c1][1] === cands[c2][1]) {
            const pairDigits = cands[c1];
            const elims = h.cells.filter(idx =>
              idx !== c1 && idx !== c2 && state.board[idx] === 0 &&
              pairDigits.some(d => cands[idx].includes(d))
            );
            if (elims.length > 0) {
              return {
                type: 'eliminate',
                technique: 'Naked Pair',
                focusCells: [c1, c2],
                elimCells: elims,
                digits: pairDigits,
                desc: `${cellLabel(c1)} and ${cellLabel(c2)} form a Naked Pair {${pairDigits.join(', ')}} in ${h.name}. Eliminate {${pairDigits.join(', ')}} from ${elims.map(cellLabel).join(', ')}.`
              };
            }
          }
        }
      }
    }
  
    // Harder patterns, simplest first
    const advanced = findClaiming(cands, houses)
      || findSubset(cands, houses, 2, true)
      || findSubset(cands, houses, 3, false)
      || findSubset(cands, houses, 3, true)
      || findFish(cands, 2)
      || findXYWing(cands)
      || findFish(cands, 3)
      || findSkyscraper(cands)
      || findTwoStringKite(cands)
      || findSimpleColoring(cands, houses)
      || findWWing(cands, houses)
      || findXYChain(cands)
      || findAIC(cands, houses);
    if (advanced) return advanced;
  
    const emptyIdx = state.board.findIndex(v => v === 0);
    if (emptyIdx !== -1) {
      return {
        type: 'place',
        technique: 'Solution Reveal (not a logical hint)',
        cell: emptyIdx,
        digit: state.solution[emptyIdx],
        elimCells: [],
        desc: `Beyond basic/intermediate patterns: ${cellLabel(emptyIdx)} resolves to ${state.solution[emptyIdx]}.`
      };
    }
    return null;
  }
  
  // --- Auto-Save & Storage ---
  function saveState() {
    if (state.difficulty === 'Daily' && state.dailyDate) {
      const { seconds, mistakes, hintLog, counted, relaxed } = state;
      prefs.dailyRun = { date: state.dailyDate, run: { seconds, mistakes, hintLog, counted, relaxed } };
      savePrefs();
    }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        difficulty: state.difficulty,
        puzzle: state.puzzle,
        solution: state.solution,
        board: state.board,
        notes: state.notes,
        history: state.history,
        redo: state.redo,
        hintLog: state.hintLog,
        selected: state.selected,
        counted: state.counted, practice: state.practice, relaxed: state.relaxed, log: state.log, ghost: state.ghost, dailyDate: state.dailyDate, notesMode: state.notesMode, numberFirst: state.numberFirst,
        mistakes: state.mistakes,
        mistakeLimitOn: state.mistakeLimitOn,
        seconds: state.seconds,
        gameOver: state.gameOver,
        won: state.won
      }));
      document.getElementById('saveStatus').textContent = 'Auto-saved';
    } catch (e) {}
  }
  
  function isPlainObject(v) {
    return !!v && typeof v === 'object' && !Array.isArray(v);
  }
  function isGridArray(a) {
    return Array.isArray(a) && a.length === 81 && a.every(v => Number.isInteger(v) && v >= 0 && v <= 9);
  }
  function normalizeNotes(notes) {
    if (!Array.isArray(notes) || notes.length !== 81) return Array.from({ length: 81 }, () => []);
    return notes.map(list => Array.isArray(list) ? [...new Set(list.filter(n => Number.isInteger(n) && n >= 1 && n <= 9))].sort((a, b) => a - b) : []);
  }
  function getPracticeStash() {
    try { return localStorage.getItem(STASH_KEY) || prefs.stash || null; } catch (e) { return prefs.stash || null; }
  }
  function setPracticeStash(raw) {
    prefs.stash = null;
    try {
      if (raw) localStorage.setItem(STASH_KEY, raw);
      else localStorage.removeItem(STASH_KEY);
    } catch (e) {}
  }
  function loadSavedState() {
    try {
      const rawPrefs = localStorage.getItem(PREFS_KEY);
      if (rawPrefs) {
        const parsedPrefs = JSON.parse(rawPrefs);
        if (isPlainObject(parsedPrefs)) prefs = { ...prefs, ...parsedPrefs };
      }
      if (prefs.theme !== 'auto' && !VALID_THEMES.includes(prefs.theme)) prefs.theme = 'auto';
      if (prefs.font !== 'large') prefs.font = 'normal';

      const rawStats = localStorage.getItem(STATS_KEY);
      if (rawStats) {
        const parsedStats = JSON.parse(rawStats);
        if (isPlainObject(parsedStats)) {
          const baseByDiff = {};
          DIFF_LIST.forEach(d => {
            const s = isPlainObject(parsedStats.byDiff?.[d]) ? parsedStats.byDiff[d] : {};
            baseByDiff[d] = {
              played: Number.isFinite(s.played) ? s.played : 0,
              won: Number.isFinite(s.won) ? s.won : 0,
              best: Number.isFinite(s.best) ? s.best : null,
              totalTime: Number.isFinite(s.totalTime) ? s.totalTime : 0
            };
          });
          stats = {
            dailyStreak: Number.isFinite(parsedStats.dailyStreak) ? parsedStats.dailyStreak : 0,
            lastDailyDate: typeof parsedStats.lastDailyDate === 'string' ? parsedStats.lastDailyDate : '',
            byDiff: baseByDiff
          };
        }
      }
  
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw);
        if (isPlainObject(saved) && isGridArray(saved.board) && isGridArray(saved.puzzle) && isGridArray(saved.solution)) {
          const sel = Number.isInteger(saved.selected) && saved.selected >= 0 && saved.selected < 81 ? saved.selected : 0;
          state = {
            ...state,
            ...saved,
            notes: normalizeNotes(saved.notes),
            selected: sel,
            history: Array.isArray(saved.history) ? saved.history : [],
            redo: Array.isArray(saved.redo) ? saved.redo : [],
            hintLog: isPlainObject(saved.hintLog) ? saved.hintLog : {},
            mistakes: Number.isInteger(saved.mistakes) && saved.mistakes >= 0 ? saved.mistakes : 0,
            seconds: Number.isFinite(saved.seconds) && saved.seconds >= 0 ? Math.floor(saved.seconds) : 0,
            paused: false,
            currentHint: null,
            counted: saved.counted ?? true
          };
          document.getElementById('saveStatus').textContent = 'Session restored';
          return true;
        }
      }
    } catch (e) {}
    return false;
  }
  
  function savePrefs() {
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch (e) {}
  }
  function saveStats() {
    try { localStorage.setItem(STATS_KEY, JSON.stringify(stats)); } catch (e) {}
  }
  
  function dayKey(back = 0, from) {
    const d = from ? new Date(...from.split('-').map((n, i) => n - (i === 1))) : new Date();
    d.setDate(d.getDate() - back);
    return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  }
  const isReplay = () => state.difficulty === 'Daily' && stats.lastDailyDate === state.dailyDate;
  function countPlayed() {
    const st = stats.byDiff[state.difficulty];
    if (state.counted || !st || isReplay()) return;
    state.counted = true; st.played++; saveStats();
  }
  
  // --- Game Lifecycle ---
  function startNewGame(diff = state.difficulty, customPuzzle = null, ready = false) {
    if (diff === 'Practice' && !customPuzzle) return leavePractice();
    if (state.difficulty === 'Daily') saveState();
    if (!customPuzzle) {
      if (diff === 'Custom' || diff === 'Practice') diff = prefs.lastDiff || 'Medium';
      prefs.lastDiff = diff; savePrefs();
    }
    if (!customPuzzle && diff === 'Extreme' && !ready) {
      document.body.classList.add('busy');  // paint the notice before the search blocks
      setTimeout(() => { try { startNewGame(diff, null, true); } finally { document.body.classList.remove('busy'); } }, 50);
      return;
    }
    state.difficulty = diff;
    state.dailyDate = diff === 'Daily' ? getDailySeed().dateStr : null;
    clearHint();
    let puzzle, solution;
  
    if (customPuzzle) {
      puzzle = customPuzzle;
      solution = [...customPuzzle];
      solveBacktrack(solution);
    } else {
      const gen = generateSudoku(diff);
      puzzle = gen.puzzle;
      solution = gen.solution;
    }
  
    state.puzzle = [...puzzle];
    state.solution = [...solution];
    state.board = [...puzzle];
    state.notes = Array.from({ length: 81 }, () => []);
    state.history = [];
    state.redo = [];
    state.hintLog = {};
    state.selected = puzzle.findIndex(v => v === 0);
    if (state.selected === -1) state.selected = 0;
    state.activeDigit = null;
    state.mistakes = 0;
    state.seconds = 0;
    state.paused = false;
    state.gameOver = false;
    state.won = false;
  
    state.counted = false;
    state.practice = null; state.relaxed = false;
    if (diff === 'Daily' && prefs.dailyRun?.date === state.dailyDate) {
      Object.assign(state, prefs.dailyRun.run);
      if (state.mistakeLimitOn) state.mistakes = Math.min(state.mistakes, 2);
    }
    saveState();
    renderAll();
  }
  
  function solveBacktrack(g) {
    let idx = -1, opts = null;
    for (let i = 0; i < 81; i++) if (g[i] === 0) {
      const o = getValidCandidatesForGrid(g, i);
      if (!opts || o.length < opts.length) { idx = i; opts = o; }
    }
    if (idx === -1) return true;
    for (const n of opts) { g[idx] = n; if (solveBacktrack(g)) return true; g[idx] = 0; }
    return false;
  }
  
  function pushHistory() {
    state.redo = [];
    state.history.push({
      board: [...state.board],
      notes: state.notes.map(arr => [...arr])
    });
    if (state.history.length > 60) state.history.shift();
  }
  
  function undoMove() {
    if (state.paused || state.gameOver || state.won || state.history.length === 0) return;
    const prev = state.history.pop();
    state.redo.push({ board: [...state.board], notes: state.notes.map(a => [...a]) });
    state.board = prev.board;
    state.notes = prev.notes;
    clearHint();
    saveState();
    renderAll();
  }
  
  function redoMove() {
    if (state.paused || state.gameOver || state.won || !state.redo?.length) return;
    const next = state.redo.pop();
    state.history.push({ board: [...state.board], notes: state.notes.map(a => [...a]) });
    state.board = next.board;
    state.notes = next.notes;
    clearHint();
    saveState();
    renderAll();
  }
  
  function inputNumber(num, idx = state.selected, notesOverride = state.notesMode) {
    if (state.paused || state.gameOver || state.won) return;
    if (state.puzzle[idx] !== 0) return;
    const cur = state.board[idx];
    if (cur && (cur === state.solution[idx] || (!notesOverride && cur === num))) return;
    // Block placing or noting a digit once all 9 instances are already on the board
    if (isDigitComplete(num)) return;
  
    if (notesOverride && state.board[idx] !== 0) return;
    clearHint();
    pushHistory();
  
    if (notesOverride) {
      const pos = state.notes[idx].indexOf(num);
      if (pos === -1) state.notes[idx].push(num);
      else state.notes[idx].splice(pos, 1);
      state.notes[idx].sort((a, b) => a - b);
    } else {
      countPlayed();
      state.board[idx] = num;
      if (num === state.solution[idx]) celebrate(idx);
      state.notes[idx] = [];
      if (num === state.solution[idx]) {
        for (const p of PEERS[idx]) {
          state.notes[p] = state.notes[p].filter(n => n !== num);
        }
        checkVictory();
      } else {
        state.mistakes++;
        if (state.mistakeLimitOn && state.mistakes >= 3) {
          state.gameOver = true;
        }
      }
      // If all 9 of this digit are now placed, clear it from notes across the board and deselect number-first
      if (isDigitComplete(num)) {
        for (let i = 0; i < 81; i++) {
          if (state.notes[i].length > 0) {
            state.notes[i] = state.notes[i].filter(n => n !== num);
          }
        }
        if (state.activeDigit === num) state.activeDigit = null;
      }
    }
    saveState();
    renderAll();
  }
  
  function eraseCell(idx = state.selected) {
    if (state.paused || state.gameOver || state.won) return;
    if (state.puzzle[idx] !== 0) return;
    clearHint();
    if (state.board[idx] && state.board[idx] === state.solution[idx]) return;
    if (state.board[idx] === 0 && !state.notes[idx].length) return;
    pushHistory();
    state.board[idx] = 0;
    state.notes[idx] = [];
    saveState();
    renderAll();
  }
  
  function fillAllCandidateNotes() {
    if (state.paused || state.gameOver || state.won) return;
    clearHint();
    pushHistory();
    for (let i = 0; i < 81; i++) {
      if (state.board[i] === 0) {
        state.notes[i] = getValidCandidatesForGrid(state.board, i).filter(d => !isDigitComplete(d));
      }
    }
    saveState();
    renderAll();
  }
  
  function checkVictory() {
    for (let i = 0; i < 81; i++) {
      if (state.board[i] !== state.solution[i]) return;
    }
    state.won = true;
    const dStat = isReplay() ? null : stats.byDiff[state.difficulty];
    state.newBest = false;
    if (dStat) {
      dStat.won++;
      dStat.totalTime += state.seconds;
      state.newBest = state.mistakeLimitOn && !state.relaxed && !Object.keys(state.hintLog || {}).length && (dStat.best === null || state.seconds < dStat.best);
      if (state.newBest) dStat.best = state.seconds;
    }
    const day = state.dailyDate || dayKey();
    if (state.difficulty === 'Daily' && stats.lastDailyDate !== day) {
      stats.dailyStreak = stats.lastDailyDate === dayKey(1, day) ? stats.dailyStreak + 1 : 1;
      stats.lastDailyDate = day;
    }
    saveStats();
  }
  
  function shareResult() {
    const hints = Object.keys(state.hintLog || {}).length;
    const text = `Sudoku Studio Pro · ${state.difficulty}${state.dailyDate ? ' ' + state.dailyDate : ''} · ${formatTime(state.seconds)} · mistakes: ${state.mistakes} · hints: ${hints}`;
    const manual = () => ask('Copy your result:', { copy: text });
    navigator.clipboard?.writeText(text).then(() => ask('Result copied.'), manual) ?? manual();
  }
  
  // Brief pop on any row, column or box that has just been completed
  function celebrate(idx) {
    const r = Math.floor(idx / 9), c = idx % 9, nine = [0, 1, 2, 3, 4, 5, 6, 7, 8];
    const units = [nine.map(k => r * 9 + k), nine.map(k => k * 9 + c),
      nine.map(k => (r - r % 3 + Math.floor(k / 3)) * 9 + c - c % 3 + k % 3)];
    const done = units.filter(u => u.every(i => state.board[i] === state.solution[i])).flat();
    setTimeout(() => done.forEach(i => document.querySelectorAll('.cell')[i]?.classList.add('done-flash')), 0);
  }
  
  // Offered only when every remaining cell has a single possible digit
  function canFinish() {
    const g = [...state.board], blanks = g.filter(v => !v).length;
    if (state.practice || state.won || state.gameOver || state.paused || !blanks || blanks > 15 || g.some((v, i) => v && v !== state.solution[i])) return false;
    for (let moved = true; moved;) {
      moved = false;
      g.forEach((v, i) => { const o = v ? [] : getValidCandidatesForGrid(g, i); if (o.length === 1) { g[i] = o[0]; moved = true; } });
    }
    return g.every(v => v);
  }
  function finishPuzzle() {
    if (state.paused || state.gameOver || state.won || state.practice) return;
    const empties = state.board.map((v, i) => v ? -1 : i).filter(i => i >= 0);
    if (!empties.length) return;
    clearHint();
    pushHistory();
    countPlayed();
    for (const i of empties) {
      const d = state.solution[i];
      state.board[i] = d;
      state.notes[i] = [];
      for (const p of PEERS[i]) {
        if (state.notes[p].length) state.notes[p] = state.notes[p].filter(n => n !== d);
      }
    }
    state.activeDigit = null;
    checkVictory();
    celebrate(empties[empties.length - 1]);
    saveState();
    renderAll();
  }
  
  function copyText(field) {
    const said = ok => ask(ok ? 'Copied.' : 'Copying was blocked. Select the text and copy it yourself.');
    const fallback = () => { field.select(); said(document.execCommand('copy')); };
    navigator.clipboard?.writeText(field.value).then(() => said(true), fallback) ?? fallback();
  }
  
  // Technique practice: each entry is [puzzle, k]; k solver steps lead to the position
  const PRACTICE = {"Pointing Pair/Triple":[["000002030019000568003005010000400000045007000700260300000020000000914700300000040",20],["109005007030001000078004090200030000000600000063470008700000080006000400000057006",10],["010020003000000050500300000601090070090804605000000098020060800000040009040009001",1],["400000100000200003000008004910800500500000867048500000006157000000980070050000000",10],["300005009040006000706023400507090000830600005009000602000000204000078000000050000",15],["069000080000001040070094050000000600000030890030206004200000000004005062600180000",31]],"Box-Line Reduction":[["000002030019000568003005010000400000045007000700260300000020000000914700300000040",21],["300005009040006000706023400507090000830600005009000602000000204000078000000050000",21],["000005400019000070000900302302008000000072000006000030090400020030001740040003800",13],["030080000009600004000700090500000000000001840004078315010060903023000000008004000",19],["004000010800000004003080096010008000309005078007300062090000087030009000600050200",6],["000000005170003608640000070000000010000009000014250800000830006320600000460007001",10]],"Naked Pair":[["000002030019000568003005010000400000045007000700260300000020000000914700300000040",22],["300005009040006000706023400507090000830600005009000602000000204000078000000050000",18],["000190500060058000095000074840000006000020090250600030080040000600700000001500000",35],["000005400019000070000900302302008000000072000006000030090400020030001740040003800",21],["973080040080000001000000300000608000090450000000712400009000070030500600008020005",7],["000027060005100000040003010000800100301009680620000059100400090500000000000060007",29]],"Hidden Pair":[["300005009040006000706023400507090000830600005009000602000000204000078000000050000",22],["000005400019000070000900302302008000000072000006000030090400020030001740040003800",16],["048000005000805270009070030001000008092000600030100007024060000000700040000008006",19],["579002300800040069000000000012009608080074000700000090000900040100500007060000020",31],["004000010800000004003080096010008000309005078007300062090000087030009000600050200",9],["000000005170003608640000070000000010000009000014250800000830006320600000460007001",11]],"Naked Triple":[["973080040080000001000000300000608000090450000000712400009000070030500600008020005",10],["890000007300000800050230609130070000006400003007000000010506000000009050009003002",25],["007020000080060045090004007300000104025000070000500030000049060409200001000006000",24],["206009170000000000051000006040970500000050030007000001002003004700200800000805900",27],["094700000010080700730004600000040500000000013080200009003008060050070000000620001",20],["090002307830090000002500900020000000008040501700000000009400600007000010500310040",21]],"Hidden Triple":[["070002980002100000900800000000504000806000107000001830091000700000000000060305201",30],["008460013000000000700050620502000000001080000970023000000600030000000905010708400",29],["000000030500000201008130094003000400000850300020094800040007950701040000060000000",17],["043000008000009070509000000300090407460208000000300200050001030806005000000900020",12],["531000400000400010000000270000308096090600000300000052000140920000200000060070008",19],["030400000000800206000000084700003500000040023053980000290030070001006000046000000",20]],"X-Wing":[["000030000000001000000000730408093510790800003300060070579000600800675000000010000",35],["000005400019000070000900302302008000000072000006000030090400020030001740040003800",25],["000000100030000548502000000600450007080000000300070490865007000000530070000002004",29],["000027060005100000040003010000800100301009680620000059100400090500000000000060007",30],["048000005000805270009070030001000008092000600030100007024060000000700040000008006",20],["003000008107000000000046570200703080600090304000080900045002003000400000080007000",29]],"XY-Wing":[["000030000000001000000000730408093510790800003300060070579000600800675000000010000",36],["109005007030001000078004090200030000000600000063470008700000080006000400000057006",28],["000027060005100000040003010000800100301009680620000059100400090500000000000060007",31],["048000005000805270009070030001000008092000600030100007024060000000700040000008006",46],["400009006890000050000000000000301020000040600049006080306000002080093001007500004",39],["001065000500098071200000900710000004005000000000800000003006080007400016800001009",34]],"Swordfish":[["020001700008050000000240000000090005803000002000608100306000070000400900409307060",19],["000000006150002740003000900860000000000890060005400093070000002008000300002106500",35],["095000000004025680000030700000010070508000000000890000002080590010400807000006001",32],["000820071006000800050600040730000010000450020200080060008000002040070000570002000",35],["000103200200000070001067000020000350005396000400000000082900000000000038036050400",29],["920040000308901400000000280206080000079000000000000076000005094000010002800003100",47]],"Skyscraper":[["300005009040006000706023400507090000830600005009000602000000204000078000000050000",28],["000005400019000070000900302302008000000072000006000030090400020030001740040003800",30],["000027060005100000040003010000800100301009680620000059100400090500000000000060007",34],["000670000000020609010009000500006087203900050071000003020001098007000040000540006",26],["000001005604000000000040760007000010200030009090800340050008200400900080901060000",21],["070002980002100000900800000000504000806000107000001830091000700000000000060305201",32]],"Two-String Kite":[["109005007030001000078004090200030000000600000063470008700000080006000400000057006",11],["000005400019000070000900302302008000000072000006000030090400020030001740040003800",19],["579002300800040069000000000012009608080074000700000090000900040100500007060000020",32],["004000010800000004003080096010008000309005078007300062090000087030009000600050200",7],["000000005170003608640000070000000010000009000014250800000830006320600000460007001",18],["400009006890000050000000000000301020000040600049006080306000002080093001007500004",34]],"Simple Coloring":[["000000100030000548502000000600450007080000000300070490865007000000530070000002004",30],["400009006890000050000000000000301020000040600049006080306000002080093001007500004",37],["001065000500098071200000900710000004005000000000800000003006080007400016800001009",33],["004000270100000000007060001000040700623070005040000603050004000000819306000003000",26],["000700200068020100000009085400007000010680000000040001601400900905000007000800020",23],["600000589000008026900400003000000090007060008004320070500700002030000000009802000",28]],"W-Wing":[["000005400019000070000900302302008000000072000006000030090400020030001740040003800",26],["973080040080000001000000300000608000090450000000712400009000070030500600008020005",15],["030080000009600004000700090500000000000001840004078315010060903023000000008004000",20],["890000007300000800050230609130070000006400003007000000010506000000009050009003002",32],["000070000500030206060000104450003090600059008007000000000008010000140685000300000",40],["300004200201000000007035090080000001005893007003000000000400380000001076500700000",22]],"XY-Chain":[["000005400019000070000900302302008000000072000006000030090400020030001740040003800",28],["000000100030000548502000000600450007080000000300070490865007000000530070000002004",31],["973080040080000001000000300000608000090450000000712400009000070030500600008020005",18],["048000005000805270009070030001000008092000600030100007024060000000700040000008006",25],["579002300800040069000000000012009608080074000700000090000900040100500007060000020",33],["000070069700809000000000500005037000001000390906400800060000000000500436000046010",26]],"AIC":[["109005007030001000078004090200030000000600000063470008700000080006000400000057006",12],["000005400019000070000900302302008000000072000006000030090400020030001740040003800",20],["048000005000805270009070030001000008092000600030100007024060000000700040000008006",21],["004000010800000004003080096010008000309005078007300062090000087030009000600050200",8],["000000005170003608640000070000000010000009000014250800000830006320600000460007001",14],["400009006890000050000000000000301020000040600049006080306000002080093001007500004",27]]};
  function applyStep(h) {
    if (h.type === 'place') { state.board[h.cell] = h.digit; state.notes[h.cell] = []; }
    else h.elimCells.forEach(i => state.notes[i] = state.notes[i].filter(d => !h.digits.includes(d)));
  }
  function practicePosition([text, k]) {
    const saved = { board: state.board, notes: state.notes, solution: state.solution };
    try {
      const puzzle = [...text].map(Number), solution = [...puzzle];
      solveBacktrack(solution);
      state.board = [...puzzle]; state.solution = solution;
      state.notes = puzzle.map((v, i) => v ? [] : getValidCandidatesForGrid(puzzle, i));
      for (let n = 0; n < k; n++) applyStep(findLogicHint());
      const h = findLogicHint(), board = [...state.board];
      const notes = state.notes.map((list, i) => board[i] ? [] : list.filter(d => getValidCandidatesForGrid(board, i).includes(d)));
      return { h, board, notes };
    } finally {
      Object.assign(state, saved);
    }
  }
  function leavePractice() {
    const saved = getPracticeStash();
    setPracticeStash(null); savePrefs();
    if (!saved) { state.practice = null; state.notesMode = false; return startNewGame(prefs.lastDiff || 'Medium'); }
    clearHint();
    try {
      const parsed = JSON.parse(saved);
      if (isPlainObject(parsed) && isGridArray(parsed.board) && isGridArray(parsed.puzzle) && isGridArray(parsed.solution)) {
        state = {
          ...state,
          practice: null,
          ...parsed,
          notes: normalizeNotes(parsed.notes),
          history: Array.isArray(parsed.history) ? parsed.history : [],
          redo: Array.isArray(parsed.redo) ? parsed.redo : [],
          hintLog: isPlainObject(parsed.hintLog) ? parsed.hintLog : {},
          selected: Number.isInteger(parsed.selected) && parsed.selected >= 0 && parsed.selected < 81 ? parsed.selected : 0,
          currentHint: null,
          paused: false,
          activeDigit: null
        };
        saveState(); renderAll();
        return;
      }
    } catch (e) {}
    state.practice = null; state.notesMode = false;
    startNewGame(prefs.lastDiff || 'Medium');
  }
  function renderPracticeBar() {
    const p = state.practice;
    document.body.classList.toggle('practicing', !!p);
    document.getElementById('practiceBar').hidden = !p;
    document.getElementById('autoNotesBtn').hidden = document.getElementById('clearBtn').hidden = !!p;
    if (!p) return;
    const lost = state.board.findIndex((v, i) => !v && !state.notes[i].includes(state.solution[i]));
    document.getElementById('practiceText').textContent = p.done ? `Solved: ${p.name}`
      : lost < 0 ? `Practice: ${p.name}` : `${cellLabel(lost)} has lost a mark it needs. Put it back or press Undo.`;
  }
  function startPractice(name) {
    if (!state.practice) setPracticeStash(JSON.stringify({ ...state, currentHint: null }));
    prefs.practiceTurn = (prefs.practiceTurn || 0) + 1;
    const { h, board, notes } = practicePosition(PRACTICE[name][prefs.practiceTurn % PRACTICE[name].length]);
    startNewGame('Custom', board);
    const cut = h.elimCells.flatMap(i => h.digits.filter(d => notes[i].includes(d)).map(d => [i, d]));
    Object.assign(state, { difficulty: 'Practice', notes, notesMode: true, numberFirst: false, practice: { name, cut } });
    savePrefs(); saveState(); renderAll();
    ask(`Find the ${name} and remove the pencil marks it rules out. Notes is on: tap a cell, then the digit. Logic Hint helps if you get stuck.`);
  }
  function checkPractice() {
    const p = state.practice;
    if (!p || p.done || !p.cut.every(([i, d]) => state.board[i] ? state.board[i] === state.solution[i]
      : state.notes[i].includes(state.solution[i]) && !state.notes[i].includes(d))) return;
    p.done = true; saveState();
    if (!Object.keys(state.hintLog || {}).length && !(prefs.solved ||= []).includes(p.name)) { prefs.solved.push(p.name); savePrefs(); }
    const text = Object.keys(state.hintLog || {}).length ? `That was the ${p.name}.` : `Well done, you found the ${p.name}!`;
    setTimeout(() => ask(`${text} Try another one?`, { onYes: () => startPractice(p.name) }), 50);
  }
  
  function clearHint() {
    state.currentHint = null;
    assistantStep = 0;
    document.getElementById('hintBox').classList.remove('show');
  }
  
  function findHint() {
    const notes = state.notes;
    let boardHint;
    try {
      state.notes = notes.map(() => []);
      boardHint = findLogicHint();  // from the board alone, so the reason given is true
    } finally {
      state.notes = notes;
    }
    if (boardHint && (boardHint.type === 'eliminate' || /Reveal/.test(boardHint.technique))) {
      const notesHint = findLogicHint();
      if (notesHint) {
        const sig = h => [h.technique, h.type, h.cell, h.digit, h.focusCells, h.elimCells, h.digits].join('|');
        const usedNotes = sig(notesHint) !== sig(boardHint);
        if (usedNotes) notesHint.desc += ' (This goes by your notes.)';
        return notesHint;
      }
    }
    return boardHint;
  }
  
  function showHint() {
    const h = state.currentHint;
    if (!h) return;
    if (assistantStep > 0) {
      h.revealed = true;
      state.selected = h.type === 'eliminate' ? h.focusCells[0] : h.cell;
    }
    renderAll();
  }
  
  function triggerHint() {
    if (state.paused || state.gameOver || state.won) return;
    if (state.currentHint) assistantStep++;
    else {
      assistantStep = 0;
      const h = state.currentHint = findHint();
      if (!h) return;
      // Count each distinct hint once, even if it is closed and asked for again
      state.hintLog ||= {};
      state.hintLog[[h.technique, h.cell, h.focusCells, h.elimCells].join('|')] = h.technique;
      saveState();
    }
    showHint();
  }
  
  function applyHint() {
    const h = state.currentHint;
    if (!h || state.paused || state.gameOver || state.won) return;
    if (!h.revealed) return triggerHint();
    if (h.type === 'place') {
      const prevNotesMode = state.notesMode;
      state.notesMode = false;
      inputNumber(h.digit, h.cell);
      state.notesMode = prevNotesMode;
    } else if (h.type === 'fix') {
      eraseCell(h.cell);
    } else if (h.type === 'eliminate') {
      pushHistory();
      for (const idx of h.elimCells) {
        if (!state.notes[idx].includes(state.solution[idx])) {
          state.notes[idx] = getValidCandidatesForGrid(state.board, idx).filter(d => !isDigitComplete(d));
        }
        state.notes[idx] = state.notes[idx].filter(n => !h.digits.includes(n));
      }
      clearHint();
      saveState();
      renderAll();
    }
  }
  
  // --- Rendering ---
  function formatTime(sec) {
    const m = Math.floor(sec / 60).toString().padStart(2, '0');
    const s = (sec % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  }
  
  function renderAll() {
    beforeRenderHooks.forEach(fn => fn());
    if (prefs.theme === 'auto') { prefs.theme = autoTheme(); savePrefs(); }  // first visit, or saved by the removed Auto option
    document.documentElement.setAttribute('data-skin', prefs.theme);
    document.documentElement.setAttribute('data-font', prefs.font);
    document.getElementById('themeSelect').value = prefs.theme;
    document.getElementById('finishBtn').hidden = !canFinish();
    checkPractice();
    renderPracticeBar();
    document.getElementById('fontToggleBtn').textContent = `Font: ${prefs.font === 'large' ? 'Large' : 'Normal'}`;
  
    document.querySelectorAll('#diffTabs button').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.diff === state.difficulty);
    });
  
    document.querySelector('#diffTabs [data-diff="Daily"]').textContent = `Daily: ${dailyLevel(getDailySeed().dateStr)}`;
    const row = document.getElementById('diffTabs'), tab = row.querySelector('.active');
    if (tab && row.dataset.shown !== state.difficulty) {
      row.dataset.shown = state.difficulty;
      row.scrollLeft = tab.offsetLeft - row.offsetLeft - (row.clientWidth - tab.offsetWidth) / 2;
    }
    document.getElementById('mistakeCount').textContent = state.mistakeLimitOn
      ? `${state.mistakes}/3`
      : `${state.mistakes} (Relaxed)`;
    document.getElementById('timerDisplay').textContent = formatTime(state.seconds);
    document.getElementById('pauseBtn').textContent = state.paused ? 'Resume' : 'Pause';
  
    const notesBtn = document.getElementById('notesBtn');
    notesBtn.querySelector('span').textContent = `Notes: ${state.notesMode ? 'ON' : 'OFF'}`;
    notesBtn.classList.toggle('active-toggle', state.notesMode);
  
    const numFirstBtn = document.getElementById('numFirstBtn');
    numFirstBtn.textContent = `Input: ${state.numberFirst ? 'Number-First' : 'Cell-First'}`;
    numFirstBtn.classList.toggle('active-toggle', state.numberFirst);
  
    renderBoard();
    renderNumpad();
    renderProgress();
    renderAssistant();
    renderOverlay();
    afterRenderHooks.forEach(fn => fn());
  }
  
  let assistantStep = 0;
  function renderProgress() {
    const total = state.puzzle.filter(v => v === 0).length;
    const correct = state.board.filter((v,i) => state.puzzle[i] === 0 && v !== 0 && v === state.solution[i]).length;
    const pct = total ? Math.round(correct / total * 100) : 100;
    document.getElementById('progressPercent').textContent = pct + '%';
    document.getElementById('progressFill').style.width = pct + '%';
    document.getElementById('progressTrack').setAttribute('aria-valuenow', pct);
    document.getElementById('progressMeta').textContent = `${correct} of ${total} correct · ${total - correct} remaining`;
  }
  function assistantLines(h) {
    if (!h) return [];
    const where = (h.type === 'eliminate' ? h.focusCells : [h.cell]).map(cellLabel).join(', ');
    return ['Try to spot it yourself. Press Next to see the cells.', `Look at ${where}.`, h.desc];
  }
  function renderAssistant() {
    const h = state.currentHint;
    const lines = assistantLines(h);
    assistantStep = Math.max(0, Math.min(assistantStep, lines.length - 1));
    document.getElementById('hintBox').classList.toggle('show', !!h);
    if (!h) return;
    document.getElementById('hintTitle').textContent = `Hint: ${h.technique}`;
    document.getElementById('hintLegend').hidden = !(h.revealed && h.type === 'eliminate');
    const list = document.getElementById('assistantSteps');
    list.innerHTML = '';
    lines.slice(0, assistantStep + 1).forEach((text, i) => {
      const li = document.createElement('li'); li.textContent = text;
      if (i === assistantStep) li.className = 'current';
      list.appendChild(li);
    });
    document.getElementById('assistantPrevBtn').disabled = assistantStep === 0;
    document.getElementById('assistantNextBtn').disabled = assistantStep >= lines.length - 1;
    document.getElementById('assistantApplyBtn').disabled = !h.revealed || state.paused || state.gameOver || state.won;
  }
  let boardCells = null;
  function ensureBoardCells() {
    const boardEl = document.getElementById('board');
    if (boardCells && boardEl.children.length === 81) return boardCells;
    boardEl.innerHTML = '';
    boardCells = [];
    for (let i = 0; i < 81; i++) {
      const r = Math.floor(i / 9), c = i % 9;
      const cell = document.createElement('div');
      cell.className = 'cell';
      cell.dataset.idx = i;
      cell.dataset.r = r;
      cell.dataset.c = c;
      cell.setAttribute('role', 'gridcell');
      boardEl.appendChild(cell);
      boardCells.push(cell);
    }
    if (!boardEl.dataset.wired) {
      boardEl.dataset.wired = '1';
      boardEl.addEventListener('click', e => {
        const cell = e.target.closest('.cell');
        if (!cell) return;
        const i = Number(cell.dataset.idx);
        state.selected = i;
        if (state.numberFirst && state.activeDigit) inputNumber(state.activeDigit, i);
        renderAll();
      });
      boardEl.addEventListener('animationend', e => {
        if (e.animationName === 'doneFlash') e.target.classList.remove('done-flash');
      });
    }
    return boardCells;
  }
  function renderBoard() {
    const boardEl = document.getElementById('board');
    const cells = ensureBoardCells();
    const keepFocus = boardEl.contains(document.activeElement);
  
    const selVal = state.numberFirst && state.activeDigit
      ? state.activeDigit
      : state.board[state.selected];
    const peers = PEER_SETS[state.selected];
    const h = state.currentHint?.revealed ? state.currentHint : null;
    const effectiveCands = h?.type === 'eliminate' ? getEffectiveCandidates() : null;
  
    for (let i = 0; i < 81; i++) {
      const r = Math.floor(i / 9), c = i % 9;
      const cell = cells[i];
      const keepFlash = cell.classList.contains('done-flash');
      cell.className = 'cell';
      if (keepFlash) cell.classList.add('done-flash');
  
      if (i === state.selected) cell.classList.add('selected');
      else if (!state.numberFirst && peers.has(i)) cell.classList.add('peer');
  
      if (selVal && state.board[i] === selVal) cell.classList.add('match');
  
      if (h) {
        if (h.type === 'place' && h.cell === i) cell.classList.add('hint-target');
        if (h.focusCells && h.focusCells.includes(i)) {
          cell.classList.add('hint-target');
          if (h.type === 'eliminate') cell.classList.add('hint-pattern');
        }
        if (h.elimCells && h.elimCells.includes(i)) cell.classList.add('hint-elim');
      }
  
      const val = state.board[i];
      const inFocus = h?.type === 'eliminate' && h.focusCells.includes(i);
      const inElim = h?.type === 'eliminate' && h.elimCells.includes(i);
      const shown = (inFocus || inElim) ? effectiveCands[i] : state.notes[i];
      if (val !== 0) {
        cell.textContent = val;
        if (state.puzzle[i] !== 0) cell.classList.add('given');
        else {
          cell.classList.add('user');
          if (val !== state.solution[i]) cell.classList.add('error');
        }
      } else if (shown && shown.length > 0) {
        cell.textContent = '';
        const ng = document.createElement('div');
        ng.className = 'notes-grid';
        for (let d = 1; d <= 9; d++) {
          const sp = document.createElement('span');
          sp.className = 'note-num';
          if (shown.includes(d)) {
            sp.textContent = d;
            if (inElim && h.digits.includes(d)) sp.classList.add('hint-cut');
            else if (inFocus && (h.keep || h.digits).includes(d)) sp.classList.add('hint-keep');
            if (selVal === d) sp.classList.add('hl-note');
          }
          ng.appendChild(sp);
        }
        cell.appendChild(ng);
      } else {
        cell.textContent = '';
      }
  
      cell.tabIndex = i === state.selected ? 0 : -1;
      cell.setAttribute('aria-selected', i === state.selected ? 'true' : 'false');
      cell.setAttribute('aria-label', `Row ${r + 1}, column ${c + 1}, ${val ? val + (state.puzzle[i] ? ', given' : val !== state.solution[i] ? ', wrong' : '') : shown?.length ? 'notes ' + shown.join(' ') : 'empty'}`);
    }
    if (keepFocus) cells[state.selected]?.focus();
  }
  
  function renderNumpad() {
    const pad = document.getElementById('numpad');
    pad.innerHTML = '';
  
    for (let d = 1; d <= 9; d++) {
      const placed = getDigitPlacedCount(d);
      const rem = Math.max(0, 9 - placed);
      const complete = placed >= 9;
  
      if (complete && state.activeDigit === d) {
        state.activeDigit = null;
      }
  
      const btn = document.createElement('button');
      btn.className = 'num-btn';
      btn.disabled = complete;
      const isActive = state.numberFirst && state.activeDigit === d;
      if (complete) btn.classList.add('completed');
      if (isActive) btn.classList.add('num-first-active');
      if (state.numberFirst) btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
      btn.setAttribute('aria-label', `Digit ${d}, ${complete ? 'complete' : rem + ' left'}`);
  
      btn.innerHTML = `<span class="num-val">${d}</span><span class="num-rem">${complete ? 'Done' : rem + ' left'}</span>`;
      btn.addEventListener('click', () => {
        if (isDigitComplete(d)) return;
        if (state.numberFirst) {
          state.activeDigit = state.activeDigit === d ? null : d;
          renderAll();
        } else {
          inputNumber(d);
        }
      });
      pad.appendChild(btn);
    }
  }
  
  function hintSummary() {
    const used = Object.values(state.hintLog || {});
    if (!used.length) return 'No hints used.';
    const counts = {};
    used.forEach(t => counts[t] = (counts[t] || 0) + 1);
    const list = Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([t, n]) => `${t} ×${n}`);
    return `Hints used: ${used.length} (${list.join(', ')}).`;
  }
  
  function renderOverlay() {
    const ov = document.getElementById('pauseOverlay');
    const title = document.getElementById('overlayTitle');
    const sub = document.getElementById('overlaySub');
    const actions = document.getElementById('overlayActions');
  
    if (state.won) {
      ov.classList.add('show');
      title.textContent = state.newBest ? 'New best time!' : 'Puzzle Solved!';
      sub.textContent = `Difficulty: ${state.difficulty} • Time: ${formatTime(state.seconds)} • Mistakes: ${state.mistakes}. ${state.difficulty === 'Daily' ? `Streak: ${stats.dailyStreak}. ` : ''}${hintSummary()}`;
      actions.innerHTML = `<button class="primary" onclick="startNewGame(state.difficulty === 'Daily' ? 'Medium' : state.difficulty)">${state.difficulty === 'Daily' ? 'Play Medium' : 'Play Next'}</button><button onclick="shareResult()">Share Result</button><button onclick="showReplay()">Watch Replay</button><button onclick="sendGhost()">Send Ghost</button>`;
    } else if (state.gameOver) {
      ov.classList.add('show');
      title.textContent = 'Game Over (3/3 Mistakes)';
      sub.textContent = `Take a second chance to keep playing or start fresh. ${hintSummary()}`;
      actions.innerHTML = `
        <button class="primary" id="secondChanceBtn">Second Chance (-1 Mistake)</button>
        <button onclick="startNewGame()">New Game</button>
      `;
      document.getElementById('secondChanceBtn').onclick = () => {
        state.mistakes = 2;
        state.gameOver = false;
        saveState();
        renderAll();
      };
    } else if (state.paused) {
      ov.classList.add('show');
      title.textContent = 'Game Paused';
      sub.textContent = 'Timer stopped while paused.';
      actions.innerHTML = `<button class="primary" onclick="togglePause(false)">Resume Game</button>`;
    } else {
      ov.classList.remove('show');
    }
  }
  
  function togglePause(forceState = null) {
    if (state.won || state.gameOver) return;
    state.paused = forceState !== null ? forceState : !state.paused;
    renderAll();
  }
  
  // --- Modals ---
  // In-page dialog: alert, confirm and prompt do nothing on hosted pages
  let lastModalTrigger = null;
  function showModal(el) {
    if (!document.querySelector('.modal-backdrop.show')) lastModalTrigger = document.activeElement;
    el.classList.add('show');
  }
  function ask(text, { onYes, copy } = {}) {
    const get = id => document.getElementById(id), box = get('askModal'), field = get('askCopy');
    get('askText').textContent = text;
    field.hidden = !copy; field.value = copy || '';
    get('askNo').hidden = !onYes;
    get('askYes').onclick = () => { box.classList.remove('show'); onYes?.(); };
    get('askNo').onclick = () => box.classList.remove('show');
    showModal(box);
    if (copy) field.select(); else get(onYes ? 'askNo' : 'askYes').focus();
  }
  
  function closeModals() {
    const wasOpen = document.querySelector('.modal-backdrop.show');
    document.querySelectorAll('.modal-backdrop').forEach(m => m.classList.remove('show'));
    if (wasOpen && lastModalTrigger?.focus) {
      const target = lastModalTrigger;
      lastModalTrigger = null;
      if (document.contains(target)) target.focus();
    }
  }
  
  function openStatsModal() {
    document.getElementById('streakSummary').textContent = `Daily Challenge Streak: ${[dayKey(), dayKey(1)].includes(stats.lastDailyDate) ? stats.dailyStreak : 0} day(s)`;
    const tbody = document.getElementById('statsBody');
    tbody.innerHTML = '';
    for (const d of ['Easy','Medium','Hard','Expert','Extreme','Daily']) {
      const s = stats.byDiff[d] || { played: 0, won: 0, best: null, totalTime: 0 };
      const winPct = s.played > 0 ? Math.round((s.won / s.played) * 100) + '%' : '0%';
      const best = s.best !== null ? formatTime(s.best) : '--:--';
      const avg = s.won > 0 ? formatTime(Math.round(s.totalTime / s.won)) : '--:--';
      tbody.innerHTML += `<tr><td><strong>${d}</strong></td><td>${s.played}</td><td>${s.won}</td><td>${winPct}</td><td>${best}</td><td>${avg}</td></tr>`;
    }
    showModal(document.getElementById('statsModal'));
  }
  
  function openIoModal() {
    document.getElementById('exportArea').value = state.puzzle.join('');
    document.getElementById('importArea').value = '';
    showModal(document.getElementById('ioModal'));
  }
  
  // --- Event Wiring ---
  function okToDiscard(proceed) {
    const inProgress = !state.practice && !state.won && !state.gameOver && (state.board.some((v, i) => v !== state.puzzle[i]) || state.notes.some(n => n.length));
    if (inProgress) ask('Discard your progress on this puzzle?', { onYes: proceed }); else proceed();
  }
  document.getElementById('themeSelect').addEventListener('change', e => {
    prefs.theme = e.target.value;
    savePrefs();
    renderAll();
  });
  
  document.getElementById('fontToggleBtn').addEventListener('click', () => {
    prefs.font = prefs.font === 'normal' ? 'large' : 'normal';
    savePrefs();
    renderAll();
  });
  
  document.querySelectorAll('#diffTabs button').forEach(btn => {
    btn.addEventListener('click', () => { okToDiscard(() => startNewGame(btn.dataset.diff)); });
  });
  
  document.getElementById('newGameBtn').addEventListener('click', () => { okToDiscard(() => startNewGame(state.difficulty)); });
  document.getElementById('pauseBtn').addEventListener('click', () => togglePause());
  document.getElementById('undoBtn').addEventListener('click', undoMove);
  document.getElementById('redoBtn').addEventListener('click', redoMove);
  document.getElementById('eraseBtn').addEventListener('click', () => eraseCell());
  document.getElementById('notesBtn').addEventListener('click', () => {
    state.notesMode = !state.notesMode;
    renderAll();
  });
  document.getElementById('hintBtn').addEventListener('click', triggerHint);
  document.getElementById('menuBtn').addEventListener('click', () => document.querySelector('header').classList.toggle('menu-open'));
  document.getElementById('assistantPrevBtn').addEventListener('click', () => { assistantStep--; renderAssistant(); });
  document.getElementById('assistantNextBtn').addEventListener('click', () => { assistantStep++; showHint(); });
  document.getElementById('assistantApplyBtn').addEventListener('click', () => { applyHint(); });
  document.getElementById('closeHintBtn').addEventListener('click', () => { clearHint(); renderAll(); });
  
  document.getElementById('autoNotesBtn').addEventListener('click', fillAllCandidateNotes);
  document.getElementById('numFirstBtn').addEventListener('click', () => {
    state.numberFirst = !state.numberFirst;
    state.activeDigit = null;
    renderAll();
  });
  
  document.getElementById('mistakeToggle').addEventListener('click', () => {
    state.mistakeLimitOn = !state.mistakeLimitOn;
    if (!state.mistakeLimitOn) state.relaxed = true;
    if (!state.mistakeLimitOn && state.gameOver) state.gameOver = false;
    if (state.mistakeLimitOn) state.mistakes = Math.min(state.mistakes, 2);
    saveState();
    renderAll();
  });
  
  document.getElementById('statsBtn').addEventListener('click', openStatsModal);
  document.getElementById('resetStatsBtn').addEventListener('click', () => {
    ask('Erase all statistics and your daily streak?', { onYes: () => {
    stats.dailyStreak = 0;
    stats.lastDailyDate = '';
    ['Easy','Medium','Hard','Expert','Extreme','Daily'].forEach(d => {
      stats.byDiff[d] = { played: 0, won: 0, best: null, totalTime: 0 };
    });
    saveStats();
    state.counted = false; saveState();
    openStatsModal();
    } });
  });
  
  document.getElementById('ioBtn').addEventListener('click', openIoModal);
  document.getElementById('copyExportBtn').addEventListener('click', () => {
    copyText(document.getElementById('exportArea'));
  });
  document.getElementById('loadImportBtn').addEventListener('click', () => {
    const raw = document.getElementById('importArea').value.replace(/\s/g, '').replace(/\./g, '0');
    if (!/^[0-9]{81}$/.test(raw)) {
      ask('Please enter exactly 81 characters using digits 0-9 or dots (.).');
      return;
    }
    const arr = raw.split('').map(Number);
    if (arr.some((v, i) => v !== 0 && getPeers(i).some(p => arr[p] === v))) {
      ask('This puzzle repeats a digit in a row, column or box.');
      return;
    }
    if (!arr.includes(0)) { ask('That grid is already complete, so there is nothing to solve.'); return; }
    let found;
    try { solveDeadline = Date.now() + 8000; found = countSolutions([...arr], 2); }
    catch { ask('This puzzle takes too long to check, so it was not loaded. It may have no solution.'); return; }
    finally { solveDeadline = Infinity; }
    if (found === 0) {
      ask('This puzzle has no valid solution.');
      return;
    }
    if (found > 1) {
      ask('This puzzle has more than one solution.');
      return;
    }
    okToDiscard(() => { closeModals(); startNewGame('Custom', arr); });
  });
  
  document.getElementById('guideBtn').addEventListener('click', () => {
    showModal(document.getElementById('guideModal'));
  });
  
  document.querySelectorAll('.modal-backdrop').forEach(bd => {
    bd.addEventListener('click', e => { if (e.target === bd) closeModals(); });
  });
  
  // Keyboard Shortcuts
  document.addEventListener('keydown', e => {
    if (e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') return;
    if (e.key === 'Escape') {
      if (document.querySelector('.modal-backdrop.show')) {
        closeModals();
        return;
      }
      clearHint();
      renderAll();
      return;
    }
    if (document.querySelector('.modal-backdrop.show')) return;
    if (e.code === 'Space' && !(tabbing && e.target.closest('button'))) { e.preventDefault(); togglePause(); return; }
    if (state.paused || state.gameOver || state.won) return;
  
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) redoMove(); else undoMove();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      redoMove();
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
  
    const r = Math.floor(state.selected / 9), c = state.selected % 9;
    if (e.key === 'ArrowUp' || e.key.toLowerCase() === 'w') {
      e.preventDefault();
      state.selected = ((r + 8) % 9) * 9 + c;
      renderAll();
    } else if (e.key === 'ArrowDown' || e.key.toLowerCase() === 's') {
      e.preventDefault();
      state.selected = ((r + 1) % 9) * 9 + c;
      renderAll();
    } else if (e.key === 'ArrowLeft' || e.key.toLowerCase() === 'a') {
      e.preventDefault();
      state.selected = r * 9 + ((c + 8) % 9);
      renderAll();
    } else if (e.key === 'ArrowRight' || e.key.toLowerCase() === 'd') {
      e.preventDefault();
      state.selected = r * 9 + ((c + 1) % 9);
      renderAll();
    } else if (e.key >= '1' && e.key <= '9') {
      const d = Number(e.key);
      if (isDigitComplete(d)) return;
      if (state.numberFirst) {
        state.activeDigit = state.activeDigit === d ? null : d;
        renderAll();
      } else {
        inputNumber(d);
      }
    } else if (e.key === 'Backspace' || e.key === 'Delete' || e.key === '0') {
      eraseCell();
    } else if (e.key.toLowerCase() === 'n') {
      state.notesMode = !state.notesMode;
      renderAll();
    } else if (e.key.toLowerCase() === 'h') {
      triggerHint();
    }
  });
  
  // Auto-pause on tab hidden
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && !state.paused && !state.won && !state.gameOver) {
      togglePause(true);
    }
  });
  
  // Timer loop
  document.getElementById('finishBtn').addEventListener('click', finishPuzzle);
  document.getElementById('clearBtn').addEventListener('click', () => {
    if (state.won || state.gameOver || state.paused) return;
    clearHint(); pushHistory();
    state.board = [...state.puzzle]; state.notes = state.notes.map(() => []);
    saveState(); renderAll();
  });
  
  document.getElementById('practiceBtn').addEventListener('click', () => {
    const list = document.getElementById('practiceList');
    list.innerHTML = '';
    Object.keys(PRACTICE).forEach(name => {
      const b = document.createElement('button');
      b.textContent = prefs.solved?.includes(name) ? `✓ ${name}` : name;
      b.onclick = () => { closeModals(); startPractice(name); };
      list.appendChild(b);
    });
    showModal(document.getElementById('practiceModal'));
  });
  
  document.getElementById('practiceNext').addEventListener('click', () => state.practice && startPractice(state.practice.name));
  document.getElementById('practiceBack').addEventListener('click', leavePractice);
  
  let tabbing = false;  // true while the person moves between buttons with Tab
  document.addEventListener('keydown', e => { if (e.key === 'Tab') tabbing = true; }, true);
  document.addEventListener('pointerdown', () => { tabbing = false; }, true);
  window.addEventListener('pagehide', saveState);
  
  setInterval(() => {
    if (!state.paused && !state.won && !state.gameOver && !document.querySelector('.modal-backdrop.show')) {
      state.seconds++;
      document.getElementById('timerDisplay').textContent = formatTime(state.seconds);
      if (state.seconds % 5 === 0) saveState();
    }
  }, 1000);
  
  // Boot
  if (!loadSavedState()) {
    startNewGame('Medium');
  } else {
    renderAll();
  }
