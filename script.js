// Shared behavior for every page: analytics, visit counter, dark mode, nav highlighting.
// Loaded in <head> so the theme is set before the page paints (no light-mode flash).

// ---- Visitor tracking (Google Analytics) ----
// Lives here so every page that loads script.js is counted.
// Skipped on localhost so your own testing doesn't inflate the numbers.
(function () {
    const GA_ID = 'G-DQSFRR6M8D';
    if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) || location.protocol === 'file:') return;

    const tag = document.createElement('script');
    tag.async = true;
    tag.src = 'https://www.googletagmanager.com/gtag/js?id=' + GA_ID;
    document.head.appendChild(tag);

    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { dataLayer.push(arguments); };
    gtag('js', new Date());
    gtag('config', GA_ID);
})();

// ---- Visit counter (shown on the home page) ----
// Talks to the Cloudflare Worker in counter/. Paste its URL here after deploying,
// e.g. 'https://site-counter.yourname.workers.dev'. Empty = counter stays hidden.
const COUNTER_URL = 'https://site-counter.bimikel.workers.dev';

document.addEventListener('DOMContentLoaded', function () {
    const el = document.getElementById('visitCount');
    const box = document.getElementById('visitBox') || el;
    if (!el || !COUNTER_URL) return;

    // Count one "visit" per browser per 30 minutes, so refreshing or
    // clicking around the site doesn't inflate the number.
    const WINDOW_MS = 30 * 60 * 1000;
    let last = 0;
    try { last = Number(localStorage.getItem('visitCountedAt')) || 0; } catch (e) {}
    const isNewVisit = Date.now() - last > WINDOW_MS;

    // Testing on your own computer only reads the count, unless you're
    // also running the Worker locally (npx wrangler dev).
    const isLocal = function (host) { return /^(localhost|127\.0\.0\.1)$/.test(host); };
    const testingLocally = isLocal(location.hostname) && !isLocal(new URL(COUNTER_URL).hostname);
    const shouldCount = isNewVisit && !testingLocally;

    fetch(COUNTER_URL + (shouldCount ? '/hit' : '/count'), {
        method: shouldCount ? 'POST' : 'GET',
        signal: AbortSignal.timeout(4000),
    })
        .then(function (res) { return res.ok ? res.json() : Promise.reject(res.status); })
        .then(function (data) {
            if (shouldCount) {
                try { localStorage.setItem('visitCountedAt', String(Date.now())); } catch (e) {}
            }
            const n = data.views;
            el.textContent = '👀 ' + n.toLocaleString('en-US') + (n === 1 ? ' visit' : ' visits');
            box.hidden = false;
        })
        .catch(function () {
            // Blocked or offline: leave the counter hidden rather than show something broken.
        });
});

(function () {
    const root = document.documentElement;

    // ---- Theme ----

    // localStorage can throw (private windows, blocked storage), so wrap it.
    function savedTheme() {
        try {
            const t = localStorage.getItem('theme');
            return t === 'light' || t === 'dark' ? t : null;
        } catch (e) {
            return null;
        }
    }

    // Night (dark) is the default for everyone; a theme the visitor picked wins.
    root.setAttribute('data-theme', savedTheme() || 'dark');

    // ---- Sky ----
    // From 5 to 8pm on the visitor's clock the night sky is dusk. Rechecked every
    // minute, so it changes while the page is open.
    function setSky() {
        const hour = new Date().getHours();
        root.setAttribute('data-sky', hour >= 17 && hour < 20 ? 'dusk' : 'night');
    }
    setSky();
    setInterval(setSky, 60 * 1000);

    // Tell screen readers whether dark mode is on (the sun/moon icon is visual only).
    function syncToggleState() {
        const toggle = document.getElementById('themeToggle');
        if (toggle) toggle.setAttribute('aria-pressed', String(root.getAttribute('data-theme') === 'dark'));
    }

    function toggleTheme() {
        const next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
        root.setAttribute('data-theme', next);
        syncToggleState();
        try { localStorage.setItem('theme', next); } catch (e) {}
    }

    // ---- Navigation ----

    // Which top-level section a path belongs to. Checks path segments
    // (not just the start) so it also works when opened from a local folder.
    const SECTIONS = ['resume', 'courses', 'favorites', 'blog', 'availability'];
    function sectionOf(path) {
        const parts = path.split('/');
        return SECTIONS.find(function (s) { return parts.includes(s); }) || 'home';
    }

    // "/resume/index.html", "/resume/" and "/resume" all mean the same page.
    function normalize(path) {
        return path.replace(/index\.html$/, '').replace(/\/$/, '');
    }

    document.addEventListener('DOMContentLoaded', function () {
        // Keep the footer year current, so it doesn't need editing every January.
        const footer = document.getElementById('copyright2');
        if (footer) footer.textContent = footer.textContent.replace(/\d{4}/, String(new Date().getFullYear()));

        const toggle = document.getElementById('themeToggle');
        if (toggle) toggle.addEventListener('click', toggleTheme);
        syncToggleState();

        const currentSection = sectionOf(location.pathname);
        const currentPage = normalize(location.pathname);

        document.querySelectorAll('.navis a').forEach(function (link) {
            // link.pathname is the fully resolved path, so "../resume" and "/resume" both work.
            const isCurrent = sectionOf(link.pathname) === currentSection;
            link.classList.toggle('active', isCurrent);
            if (isCurrent) link.setAttribute('aria-current', 'page');

            // Clicking the link for the page you're already on scrolls to the top
            // instead of reloading. (Blog stays a real link on a blog post page.)
            link.addEventListener('click', function (e) {
                if (normalize(link.pathname) === currentPage) {
                    e.preventDefault();
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                }
            });
        });
    });
})();

// ---- Home page menu ----
// The cursor and preview show only while the mouse is on a menu word, or while
// an option is selected with the keyboard (Tab or the up/down arrow keys).
document.addEventListener('DOMContentLoaded', function () {
    const menu = document.getElementById('menu');
    if (!menu) return;

    const links = Array.from(menu.querySelectorAll('.menu-link'));
    // Decorative, so it's added here rather than in the HTML.
    const cursor = document.createElement('li');
    cursor.className = 'menu-cursor';
    cursor.setAttribute('aria-hidden', 'true');
    menu.appendChild(cursor);
    let current = -1; // -1 = nothing selected

    function select(i) {
        const wasHidden = current === -1;
        current = i;
        links.forEach(function (link, n) {
            link.parentElement.classList.toggle('is-current', n === i);
        });
        menu.classList.toggle('has-current', i !== -1);
        if (i === -1) return;

        const name = links[i].querySelector('.menu-name');
        const y = name.getBoundingClientRect().top - menu.getBoundingClientRect().top + name.offsetHeight / 2;
        // Slide between options, but appear in place when coming from hidden.
        if (wasHidden) cursor.style.transition = 'none';
        cursor.style.transform = 'translateY(' + y + 'px)';
        if (wasHidden) {
            cursor.getBoundingClientRect(); // apply the position before turning sliding back on
            cursor.style.transition = '';
        }
    }

    // Fall back to the option selected with the keyboard, if there is one.
    function selectFocused() {
        select(links.findIndex(function (link) { return link.matches(':focus-visible'); }));
    }

    links.forEach(function (link, i) {
        const name = link.querySelector('.menu-name');
        name.addEventListener('pointerenter', function (e) { if (e.pointerType === 'mouse') select(i); });
        name.addEventListener('pointerleave', selectFocused);
        link.addEventListener('focus', selectFocused);
        link.addEventListener('blur', function () { select(-1); });
    });

    document.addEventListener('keydown', function (e) {
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
        if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
        const inMenu = menu.contains(document.activeElement);
        // Leave the arrow keys alone when they're needed to scroll the page.
        const scrolls = document.documentElement.scrollHeight > window.innerHeight + 1;
        if (!inMenu && (scrolls || document.activeElement !== document.body)) return;
        e.preventDefault();
        // With nothing selected, down starts at the top and up starts at the bottom.
        let next = e.key === 'ArrowDown' ? current + 1 : (current === -1 ? links.length : current) - 1;
        next = (next + links.length) % links.length;
        links[next].focus({ focusVisible: true });
    });

    menu.classList.add('is-ready');
    window.addEventListener('resize', function () { select(current); });
});

// ---- Living city ----
// Cabs, a ferry and flickering windows over the skyline drawing. Purely decorative, so
// it's added here rather than in the HTML. style.css moves everything, and hides it for
// visitors who ask for reduced motion.
document.addEventListener('DOMContentLoaded', function () {
    const home = document.querySelector('.title-screen');
    const place = home || (document.querySelector('.site-footer') && document.body);
    if (!place) return;

    const cab = '<svg class="city-cab" viewBox="0 0 24 11">' +
        '<path fill="#ffc21f" d="M1 9V5.5l5-.8L9 1h8l3 3.7 3 .8V9z"/><path fill="#1b2350" d="M7.5 4.6 9.7 2h2.8v2.6zM13.5 2h3l2 2.6h-5z"/>' +
        '<path fill="#fff6d0" d="M10.5 0h4v1h-4zM0 5.5h2v2H0z"/><path fill="#ff4657" d="M22 5.5h2v2h-2z"/><circle cx="6" cy="9" r="2" fill="#05071d"/><circle cx="18" cy="9" r="2" fill="#05071d"/></svg>';
    const ferry = '<svg class="city-ferry" viewBox="0 0 134 44">' +
        '<path fill="#e8702a" d="M4 24h126l-7 12H11zM14 11h106v13H14z"/><path fill="#f4b183" d="M12 9h110v2.5H12zM2 22.5h130V25H2z"/><path fill="#e8702a" d="M36 2h16v7H36zM82 2h16v7H82z"/>' +
        '<path stroke="#fff0b8" stroke-width="5" stroke-dasharray="6 3" d="M18 17.5h99"/><path stroke="#ffc04a" stroke-width="1.5" opacity=".6" d="M14 38.5h106M26 42h80"/></svg>';
    // The top of the Empire State Building, in one pair of colors.
    const crown = function (tiers, spire) {
        return '<svg class="city-crown" viewBox="0 0 56 108"><path fill="' + tiers + '" d="M4 106V80h7V66h7V54h20v12h7v14h7v26z"/>' +
            '<path stroke="#070b2a" stroke-opacity=".35" stroke-width="1.6" d="M12 106V74M20 106V60M28 106V58M36 106V60M44 106V74"/>' +
            '<path fill="' + spire + '" d="M20 54l3-34h10l3 34z"/></svg>';
    };
    // Left and top edges of windows in the drawing's own units: lit ones that go dark
    // for a while, and dark ones that light up.
    const goDark = [[1544, 508], [1564, 626], [1544, 495], [1564, 613], [1574, 626], [1657, 447], [1668, 434], [1734, 498], [1744, 498],
        [1794, 609], [1754, 459], [1774, 537], [1764, 609], [1764, 459], [1794, 596], [1784, 511], [1838, 526], [1370, 543], [1340, 504],
        [2294, 567], [2314, 580], [2361, 592], [2130, 530], [2071, 573], [1974, 589], [666, 620], [686, 659]];
    const lightUp = [[1554, 626], [1564, 547], [1574, 613], [1554, 613], [1564, 587], [1754, 622], [1744, 596], [1744, 537], [1784, 622],
        [1744, 511], [1774, 609], [1774, 550], [1774, 570], [1734, 583], [1848, 578], [1360, 595], [1330, 517], [2361, 618], [2371, 527],
        [1954, 563], [1984, 576], [2061, 573], [676, 724], [686, 698], [636, 672]];
    const patch = function (kind) {
        return function (w, i) {
            return '<i class="city-window ' + kind + '" style="left:' + (w[0] + 0.3) / 24 + '%;top:' + (w[1] - 0.3) / 9 + '%;animation-duration:' +
                (9 + (i * 7) % 15) + 's;animation-delay:-' + (i * 5) % 19 + 's"></i>';
        };
    };

    const life = document.createElement('div');
    life.className = 'city-life';
    life.setAttribute('aria-hidden', 'true');
    life.innerHTML = '<div class="city-frame">' +
        goDark.map(patch('goes-dark')).join('') + lightUp.map(patch('lights-up')).join('') +
        crown('#9fd0ff', '#4f8dff') + crown('#b9f0c6', '#35b56a') + crown('#dcc2ff', '#9a5cf0') +
        '<div class="city-road">' + cab + cab + cab + '</div>' + ferry + '</div>';
    place.appendChild(life);
});
