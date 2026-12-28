// The entire offline resource ships with the worker. No runtime response is
// persisted, including HTML, React payloads and signed-in requests.
const quiz = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#104b38">
<title>Offline practice | SokoCampus</title>
<style>
* {box-sizing:border-box}
body {margin:0;background:#f8f8f3;color:#182821;font:1rem/1.5 system-ui,sans-serif}
main {max-width:38rem;margin:auto;padding:clamp(16px,4vw,32px)}
header {display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;color:#104b38;font-size:1.25rem}
span {color:#a43c12;background:#fff0e5;border-radius:8px;padding:6px 12px;font-size:1rem;font-weight:600}
h1 {font-size:2rem;line-height:1.15;letter-spacing:-.03em;margin:28px 0 8px}
p {margin:8px 0 20px;color:#53635a}
details {background:white;border:1px solid #c4d6cb;border-radius:14px;margin:12px 0}
summary {color:#104b38;cursor:pointer;font-weight:650;padding:16px;min-height:44px}
details p {color:#182821;background:#e7f1e9;margin:0;padding:16px;border-radius:0 0 14px 14px}
a {display:inline-block;background:#104b38;color:white;padding:12px 20px;border-radius:10px;font-weight:600;text-decoration:none}
:focus-visible {outline:3px solid #a43c12;outline-offset:3px}
footer {margin-top:24px}
</style>
</head>
<body><main>
<header><strong>SokoCampus</strong><span>Offline</span></header>
<h1>Quick study break</h1>
<p>Try each question from memory, then open it to check your answer.</p>
<details><summary>A book costs KSh 800. What do you pay after a 15% discount?</summary>
<p><strong>KSh 680.</strong> Take 10% (KSh 80) and another 5% (KSh 40) off the original price.</p></details>
<details><summary>Four students read 2, 3, 3 and 12 papers. Which is higher, the mean or the median?</summary>
<p><strong>The mean is higher.</strong> The total is 20, so the mean is 5. The two middle values are both 3, making the median 3.</p></details>
<details><summary>A survey only asks library visitors about campus study spaces. Who might it miss?</summary>
<p><strong>Students who study elsewhere.</strong> Sampling only library visitors can overstate demand for the library. Include students from other locations and online classes.</p></details>
<footer><p>Reconnect for your planner, study cards, campus posts and orders. Check your orders before repeating a payment.</p>
<a href="/campus">Retry Student hub</a></footer>
</main></body></html>`;

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET" || request.mode !== "navigate" || request.destination !== "document")
    return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname !== "/campus" || url.search) return;
  // Preserve HTTP errors. Only a failed network navigation gets the public quiz.
  event.respondWith(
    fetch(request, { cache: "no-store" }).catch(
      () =>
        new Response(quiz, {
          headers: {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "no-store",
            "Content-Security-Policy":
              "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
            "Referrer-Policy": "no-referrer",
            "X-Content-Type-Options": "nosniff",
          },
        }),
    ),
  );
});
