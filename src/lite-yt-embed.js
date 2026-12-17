/**
 * A lightweight youtube embed. Still should feel the same to the user, just MUCH faster to initialize and paint.
 *
 * Thx to these as the inspiration
 *   https://storage.googleapis.com/amp-vs-non-amp/youtube-lazy.html
 *   https://autoplay-youtube-player.glitch.me/
 *
 * Once built it, I also found these:
 *   https://github.com/ampproject/amphtml/blob/master/extensions/amp-youtube (👍👍)
 *   https://github.com/Daugilas/lazyYT
 *   https://github.com/vb/lazyframe
 */
class LiteYTEmbed extends HTMLElement {
    connectedCallback() {
        this.videoId = this.getAttribute('videoid');

        let playBtnEl = this.querySelector('.lyt-playbtn,.lty-playbtn');
        // A label for the button takes priority over a [playlabel] attribute on the custom-element
        this.playLabel = (playBtnEl && playBtnEl.textContent.trim()) || this.getAttribute('playlabel') || 'Play';

        this.dataset.title = this.getAttribute('title') || "";

        /**
         * Lo, the youtube poster image!  (aka the thumbnail, image placeholder, etc)
         *
         * See https://github.com/paulirish/lite-youtube-embed/blob/main/youtube-thumbnail-urls.md
         */
        if (!this.style.backgroundImage) {
          this.style.backgroundImage = `url("https://i.ytimg.com/vi/${this.videoId}/hqdefault.jpg")`;
          this.upgradePosterImage();
        }

        // Set up play button, and its visually hidden label
        if (!playBtnEl) {
            playBtnEl = document.createElement('button');
            playBtnEl.type = 'button';
            // Include the mispelled 'lty-' in case it's still being used. https://github.com/paulirish/lite-youtube-embed/issues/65
            playBtnEl.classList.add('lyt-playbtn', 'lty-playbtn');
            this.append(playBtnEl);
        }
        if (!playBtnEl.textContent) {
            const playBtnLabelEl = document.createElement('span');
            playBtnLabelEl.className = 'lyt-visually-hidden';
            playBtnLabelEl.textContent = this.playLabel;
            playBtnEl.append(playBtnLabelEl);
        }

        this.addNoscriptIframe();

        // for the PE pattern, change anchor's semantics to button
        if(playBtnEl.nodeName === 'A'){
            playBtnEl.removeAttribute('href');
            playBtnEl.setAttribute('tabindex', '0');
            playBtnEl.setAttribute('role', 'button');
            // fake button needs keyboard help
            playBtnEl.addEventListener('keydown', e => {
                if( e.key === 'Enter' || e.key === ' ' ){
                    e.preventDefault();
                    this.activate();
                }
            });
        }

        // On hover (or tap), warm up the TCP connections we're (likely) about to use.
        this.addEventListener('pointerover', LiteYTEmbed.warmConnections, {once: true});
        this.addEventListener('focusin', LiteYTEmbed.warmConnections, {once: true});

        // Once the user clicks, add the real iframe and drop our play button
        // TODO: In the future we could be like amp-youtube and silently swap in the iframe during idle time
        //   We'd want to only do this for in-viewport or near-viewport ones: https://github.com/ampproject/amphtml/pull/5003
        this.addEventListener('click', this.activate);

        // iPhone and iPad Safari need the YouTube iframe loaded before the tap.
        // iPad Safari may identify as a Mac, so check its touch capability too.
        const isMobileSafari = navigator.vendor.includes('Apple') &&
            !/CriOS|FxiOS|EdgiOS/.test(navigator.userAgent) &&
            (/^iP/.test(navigator.platform) ||
                (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

        // Keep the existing Player API path for other Apple and mobile browsers,
        // and for callers requesting access to the player through [js-api].
        this.playbackMode = isMobileSafari ? 'prepared' :
            this.hasAttribute('js-api') || navigator.vendor.includes('Apple') || navigator.userAgent.includes('Mobi') ? 'api' : 'basic';

        if (this.playbackMode === 'prepared') {
            this.prepareYTPlayerIframe(playBtnEl);
        }
    }

    /**
     * Add a <link rel={preload | preconnect} ...> to the head
     */
    static addPrefetch(kind, url, as) {
        const linkEl = document.createElement('link');
        linkEl.rel = kind;
        linkEl.href = url;
        if (as) {
            linkEl.as = as;
        }
        document.head.append(linkEl);
    }

    /**
     * Begin pre-connecting to warm up the iframe load
     * Since the embed's network requests load within its iframe,
     *   preload/prefetch'ing them outside the iframe will only cause double-downloads.
     * So, the best we can do is warm up a few connections to origins that are in the critical path.
     *
     * Maybe `<link rel=preload as=document>` would work, but it's unsupported: http://crbug.com/593267
     * But TBH, I don't think it'll happen soon with Site Isolation and split caches adding serious complexity.
     */
    static warmConnections() {
        if (LiteYTEmbed.preconnected) return;

        // The iframe document and most of its subresources come right off youtube.com
        LiteYTEmbed.addPrefetch('preconnect', 'https://www.youtube-nocookie.com');
        // The botguard script is fetched off from google.com
        LiteYTEmbed.addPrefetch('preconnect', 'https://www.google.com');

        // Not certain if these ad related domains are in the critical path. Could verify with domain-specific throttling.
        LiteYTEmbed.addPrefetch('preconnect', 'https://googleads.g.doubleclick.net');
        LiteYTEmbed.addPrefetch('preconnect', 'https://static.doubleclick.net');

        LiteYTEmbed.preconnected = true;
    }

    static loadYTPlayerApi() {
        if (LiteYTEmbed.ytApiPromise) return LiteYTEmbed.ytApiPromise;

        LiteYTEmbed.ytApiPromise = new Promise((res, rej) => {
            if (window.YT && window.YT.ready) {
                YT.ready(res);
                return;
            }
            var el = document.createElement('script');
            el.src = 'https://www.youtube.com/iframe_api';
            el.async = true;
            el.onload = _ => {
                YT.ready(res);
            };
            el.onerror = rej;
            document.head.append(el);
        }).catch(error => {
            LiteYTEmbed.ytApiPromise = null;
            throw error;
        });
        return LiteYTEmbed.ytApiPromise;
    }

    prepareYTPlayerIframe(playBtnEl) {
        const iframeEl = this.createBasicIframe();
        const params = this.getParams();
        params.set('autoplay', '0');
        params.set('enablejsapi', '1');
        params.set('origin', location.origin);
        iframeEl.src = `https://www.youtube.com/embed/${encodeURIComponent(this.videoId)}?${params}`;

        this.setAttribute('aria-busy', 'true');
        playBtnEl.inert = true;
        this.append(iframeEl);

        let timeoutId;
        const playerReady = LiteYTEmbed.loadYTPlayerApi().then(() => {
            if (!iframeEl.isConnected) return;
            return new Promise(resolve => {
                new YT.Player(iframeEl, {
                    events: { onReady: event => resolve(event.target) }
                });
            });
        });
        const timeout = new Promise((_, reject) => {
            timeoutId = setTimeout(() => reject(new Error('YouTube player load timed out')), 60000);
        });
        this.preparedPromise = Promise.race([playerReady, timeout]).then(player => {
            this.preparedPlayer = player;
        }).catch(() => {
            // Keep the poster usable if the early YouTube request is blocked.
            iframeEl.remove();
            this.playbackMode = this.hasAttribute('js-api') ? 'api' : 'basic';
        }).finally(() => {
            clearTimeout(timeoutId);
            this.removeAttribute('aria-busy');
            playBtnEl.inert = false;
        });
    }

    /** Return the YT Player API instance. (Public L-YT-E API) */
    async getYTPlayer() {
        if(!this.playerPromise) {
            if (this.preparedPromise) await this.preparedPromise;
            await this.activate();
        }

        return this.playerPromise;
    }

    async addYTPlayerIframe() {
        await LiteYTEmbed.loadYTPlayerApi();

        const videoPlaceholderEl = document.createElement('div')
        this.append(videoPlaceholderEl);

        const paramsObj = Object.fromEntries(this.getParams().entries());

        return new Promise(resolve => {
            const player = new YT.Player(videoPlaceholderEl, {
                width: '100%',
                videoId: this.videoId,
                playerVars: paramsObj,
                events: {
                    onReady: event => {
                        event.target.playVideo();
                        resolve(player);
                    }
                }
            });
        });
    }

    // Add the iframe within <noscript> for indexability discoverability. See https://github.com/paulirish/lite-youtube-embed/issues/105
    addNoscriptIframe() {
        const iframeEl = this.createBasicIframe();
        const noscriptEl = document.createElement('noscript');
        // Appending into noscript isn't equivalant for mysterious reasons: https://html.spec.whatwg.org/multipage/scripting.html#the-noscript-element
        noscriptEl.innerHTML = iframeEl.outerHTML;
        this.append(noscriptEl);
    }

    getParams() {
        const params = new URLSearchParams(this.getAttribute('params') || []);
        params.append('autoplay', '1');
        params.append('playsinline', '1');
        return params;
    }

    async activate(){
        if (this.classList.contains('lyt-activated')) return;
        if (this.playbackMode === 'prepared' && !this.preparedPlayer) return;
        this.classList.add('lyt-activated');

        if (this.playbackMode === 'prepared') {
            this.playerPromise = Promise.resolve(this.preparedPlayer);
            this.preparedPlayer.playVideo();
            return this.playerPromise;
        }

        if (this.playbackMode === 'api') {
            return this.playerPromise = this.addYTPlayerIframe();
        }

        const iframeEl = this.createBasicIframe();
        this.append(iframeEl);

        // Set focus for a11y
        iframeEl.focus();
    }

    createBasicIframe(){
        const iframeEl = document.createElement('iframe');
        iframeEl.width = 560;
        iframeEl.height = 315;
        // No encoding necessary as [title] is safe. https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html#:~:text=Safe%20HTML%20Attributes%20include
        iframeEl.title = this.playLabel;
        iframeEl.allow = 'accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture';
        iframeEl.allowFullscreen = true;
        // Required by Youtube to fix Error 153
        iframeEl.referrerPolicy = 'strict-origin-when-cross-origin';
        // AFAIK, the encoding here isn't necessary for XSS, but we'll do it only because this is a URL
        // https://stackoverflow.com/q/64959723/89484
        iframeEl.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(this.videoId)}?${this.getParams().toString()}`;
        return iframeEl;
    }

    /**
     * In the spirit of the `lowsrc` attribute and progressive JPEGs, we'll upgrade the reliable
     * poster image to a higher resolution one, if it's available and the element is big enough to use it.
     * hqdefault is the only size that always exists, so it's painted first and we upgrade from there.
     * JPGs rather than WebP, as YouTube's WebP thumbnails look worse at the same resolution. (#216)
     *
     * See https://github.com/paulirish/lite-youtube-embed/blob/main/youtube-thumbnail-urls.md for more details
     */
    upgradePosterImage() {
        // ResizeObserver hands us the rendered size after layout (and before paint),
        // so we pick a size without forcing a synchronous layout.
        const observer = new ResizeObserver(([entry]) => {
            const width = entry.contentRect.width * window.devicePixelRatio;
            if (!width) return; // Not rendered yet (display:none, etc). Wait for a real size.
            observer.disconnect();

            // Usable widths, once `background-size: cover` crops the letterboxing baked into the 4:3 sizes:
            //   maxresdefault: 1280px, sddefault: 640px, hqdefault: 480px
            const sizes = width > 640 ? ['maxresdefault', 'sddefault'] : width > 480 ? ['sddefault'] : [];
            // Fetch candidates in parallel and apply the biggest one that's actually available.
            let appliedIndex = sizes.length;
            sizes.forEach((size, i) => {
                const url = `https://i.ytimg.com/vi/${this.videoId}/${size}.jpg`;
                const img = new Image();
                img.fetchPriority = 'low'; // Don't compete with hqdefault, which is what LCP sees.
                img.referrerpolicy = 'origin'; // Not 100% sure it's needed, but https://github.com/ampproject/amphtml/pull/3940
                img.src = url;
                img.onload = e => {
                    // A pretty ugly hack since onerror won't fire on YouTube image 404. This is (probably) due to
                    // Youtube's style of returning data even with a 404 status. That data is a 120x90 placeholder image.
                    // … per "annoying yt 404 behavior" in the .md
                    const noAvailablePoster = e.target.naturalHeight == 90 && e.target.naturalWidth == 120;
                    if (noAvailablePoster || i > appliedIndex) return;

                    appliedIndex = i;
                    this.style.backgroundImage = `url("${url}")`;
                };
            });
        });
        observer.observe(this);
    }
}
// Register custom element
if (!customElements.get('lite-youtube')) {
    customElements.define('lite-youtube', LiteYTEmbed);
}
