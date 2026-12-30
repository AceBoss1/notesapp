// YouTube's own player on our pages (Academy lessons, the election page): its script, loaded once per page, and the little of it we use.
// developers.google.com/youtube/iframe_api_reference
export type YTPlayer = {
  getCurrentTime(): number; getDuration(): number; getPlayerState(): number; destroy(): void;
  loadVideoById(id: string): void; cueVideoById(id: string): void;
};
export type YTEvents = { onReady?: () => void; onStateChange?: (e: { data: number }) => void; onError?: (e: { data: number }) => void };
export type YTNamespace = { Player: new (el: HTMLIFrameElement, opts: { events?: YTEvents }) => YTPlayer };
declare global { interface Window { YT?: YTNamespace; onYouTubeIframeAPIReady?: () => void } }

let ytApi: Promise<YTNamespace> | null = null;
export function loadYouTubeApi(): Promise<YTNamespace> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (!ytApi) {
    ytApi = new Promise<YTNamespace>((resolve, reject) => {
      const prev = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => { prev?.(); if (window.YT) resolve(window.YT); };
      const s = document.createElement("script");
      s.src = "https://www.youtube.com/iframe_api";
      s.async = true;
      s.onerror = () => { ytApi = null; reject(new Error("YouTube's player didn't load")); };
      document.head.appendChild(s);
    });
  }
  return ytApi;
}
