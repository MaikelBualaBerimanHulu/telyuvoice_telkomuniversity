import '../css/app.css';
import './bootstrap';

(function initAnimations() {
    const prefersReduced =
        typeof window !== 'undefined' &&
        window.matchMedia &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced) return;

    document.documentElement.classList.add('anim-ready');

    document.addEventListener('DOMContentLoaded', () => {
        const animatedEls = Array.from(document.querySelectorAll('[data-animate]'));

        // Immediately reveal items already within the initial viewport
        const vh = window.innerHeight || 800;
        for (const el of animatedEls) {
            const rect = el.getBoundingClientRect();
            if (rect.top < vh * 0.96 && rect.bottom > 0) {
                el.classList.add('is-in');
            }
        }

        // Scroll in-and-out observer
        if ('IntersectionObserver' in window && animatedEls.length > 0) {
            const observer = new IntersectionObserver(
                (entries) => {
                    for (const entry of entries) {
                        if (entry.isIntersecting) {
                            entry.target.classList.add('is-in');
                        } else {
                            entry.target.classList.remove('is-in');
                        }
                    }
                },
                {
                    threshold: 0.06,
                    rootMargin: '0px 0px -20px 0px',
                }
            );

            for (const el of animatedEls) {
                observer.observe(el);
            }
        } else {
            for (const el of animatedEls) {
                el.classList.add('is-in');
            }
        }

        // Smooth FAQ close ("out") animation
        const detailItems = document.querySelectorAll('details');
        detailItems.forEach((details) => {
            const summary = details.querySelector('summary');
            if (!summary) return;
            summary.addEventListener('click', (event) => {
                if (!details.open) return;
                event.preventDefault();
                if (details.classList.contains('faq-closing')) return;
                details.classList.add('faq-closing');
                setTimeout(() => {
                    details.open = false;
                    details.classList.remove('faq-closing');
                }, 155);
            });
        });

        // Flash message smooth dismiss ("out")
        document.querySelectorAll('[data-dismiss-flash]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const banner = btn.closest('.flash-banner');
                if (!banner) return;
                banner.classList.add('is-leaving');
                setTimeout(() => banner.remove(), 180);
            });
        });

        // Subtle page-out animation on same-origin navigation
        const mainShell = document.querySelector('main.page-shell');
        if (mainShell) {
            document.addEventListener('click', (event) => {
                if (event.defaultPrevented) return;
                if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
                    return;
                }
                const link = event.target.closest('a[href]');
                if (!link) return;
                const href = link.getAttribute('href') || '';
                if (
                    !href ||
                    href.startsWith('#') ||
                    href.startsWith('mailto:') ||
                    href.startsWith('tel:') ||
                    link.hasAttribute('download') ||
                    (link.target && link.target !== '_self')
                ) {
                    return;
                }
                let url;
                try {
                    url = new URL(link.href, window.location.origin);
                } catch {
                    return;
                }
                if (url.origin !== window.location.origin) return;
                if (url.pathname === window.location.pathname && url.search === window.location.search && url.hash) {
                    return;
                }

                event.preventDefault();
                mainShell.classList.add('page-leaving');
                setTimeout(() => {
                    window.location.href = url.href;
                }, 135);
            });
        }
    });

    // Ensure browser back/forward cache never leaves main hidden
    window.addEventListener('pageshow', () => {
        const mainShell = document.querySelector('main.page-shell');
        if (mainShell) {
            mainShell.classList.remove('page-leaving');
        }
    });
})();
