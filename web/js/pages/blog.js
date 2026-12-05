export function initBlogPage() {
  const filterBtns = document.querySelectorAll('.l-blog-filter-btn[data-cat]');
  const cards = document.querySelectorAll('[data-blog-cat]');
  if (filterBtns.length && cards.length) {
    filterBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const cat = btn.dataset.cat;
        filterBtns.forEach((b) => b.classList.toggle('active', b === btn));
        cards.forEach((card) => {
          const matches = cat === 'all' || card.dataset.blogCat === cat;
          card.classList.toggle('hidden', !matches);
        });
      });
    });
  }

  const progressBar = document.getElementById('blogProgressBar');
  const articleEl = document.querySelector('article.l-article-prose, .l-article-body');
  if (progressBar && articleEl) {
    const updateProgress = () => {
      const rect = articleEl.getBoundingClientRect();
      const total = Math.max(1, articleEl.offsetHeight - window.innerHeight * 0.55);
      const passed = Math.max(0, -rect.top + window.innerHeight * 0.25);
      const pct = Math.min(100, Math.round((passed / total) * 100));
      progressBar.style.width = `${pct}%`;
    };
    window.addEventListener('scroll', updateProgress, { passive: true });
    updateProgress();
  }
}
