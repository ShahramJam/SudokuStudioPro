// Lighthouse CI audits the local static site, not production, on each PR.
// Baseline collection is informational; set performance budgets after measuring.
module.exports = {
  ci: {
    collect: {
      startServerCommand: 'python3 -m http.server 8765 --bind 127.0.0.1',
      startServerReadyPattern: 'Serving HTTP',
      startServerReadyTimeout: 15000,
      url: [['http:', '', '127.0.0.1:8765', 'index.html'].join('/')],
      numberOfRuns: 2,
      settings: {
        preset: 'mobile',
        chromeFlags: '--no-sandbox --disable-dev-shm-usage'
      }
    },
    assert: {
      assertions: {
        'categories:performance': ['warn', { minScore: 0.7 }],
        'categories:accessibility': ['warn', { minScore: 0.8 }]
      }
    },
    upload: { target: 'filesystem', outputDir: '.lighthouseci/reports' }
  }
};
