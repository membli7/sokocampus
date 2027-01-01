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
main {max-width:42rem;overflow-wrap:anywhere;margin:auto;padding:clamp(16px,4vw,32px)}
header {display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;color:#104b38;font-size:1.25rem}
span {color:#a43c12;background:#fff0e5;border-radius:8px;padding:6px 12px;font-size:1rem;font-weight:600}
h1 {font-size:2rem;line-height:1.15;letter-spacing:-.03em;margin:28px 0 8px}
h2 {margin:28px 0 12px;font-size:1.3rem;scroll-margin-top:12px}
p {margin:8px 0 20px;color:#53635a}
nav {display:grid;grid-template-columns:repeat(auto-fit,minmax(min(14rem,100%),1fr));gap:10px}
nav a {background:white;color:#104b38;border:1px solid #104b38}
section a,header a {color:#104b38;background:transparent;padding-inline:0;text-decoration:underline;font-size:1rem}
nav a:hover,summary:hover {background:#e7f1e9}
details {background:white;border:1px solid #c4d6cb;border-radius:14px;margin:12px 0}
summary {color:#104b38;cursor:pointer;font-weight:650;padding:16px;min-height:44px}
details p {color:#182821;background:#e7f1e9;margin:0;padding:16px;border-radius:0 0 14px 14px}
a {display:inline-block;background:#104b38;color:white;padding:12px 20px;border-radius:10px;font-weight:600;text-decoration:none}
:focus-visible {outline:3px solid #a43c12;outline-offset:3px}
footer {margin-top:20px;border-top:1px solid #c4d6cb;padding-top:12px}
</style>
</head>
<body><main>
<header><strong>SokoCampus</strong><span>Offline</span><a href="/campus">Try online</a></header>
<h1>Quick study break</h1>
<p>12 questions in four topics. Try each from memory, then open it to check your answer. Your progress stays on this page.</p>
<nav id="topics" aria-label="Practice topics" tabindex="-1">
<a href="#numbers">Everyday maths</a>
<a href="#research">Research skills</a>
<a href="#computing">Computing</a>
<a href="#business">Campus business</a>
</nav>
<section aria-labelledby="numbers">
<h2 id="numbers" tabindex="-1">Everyday maths</h2>
<details><summary>A book costs KSh 800. What do you pay after a 15% discount?</summary>
<p><strong>KSh 680.</strong> Take 10% (KSh 80) and another 5% (KSh 40) off the original price.</p></details>
<details><summary>You have 90 minutes for a 60-mark paper. After 12 minutes for review, how long can you spend on 10 marks?</summary>
<p><strong>13 minutes.</strong> Divide the remaining 78 minutes by six groups of 10 marks.</p></details>
<details><summary>You scored 70% on coursework worth 40% of the unit. What exam score gives you 64% overall?</summary>
<p><strong>60%.</strong> Coursework contributes 28 points. The remaining 36 points must come from the exam worth 60 points.</p></details>
<a href="#topics">Back to topics</a></section>
<section aria-labelledby="research">
<h2 id="research" tabindex="-1">Research skills</h2>
<details><summary>Four students read 2, 3, 3 and 12 papers. Which is higher, the mean or the median?</summary>
<p><strong>The mean is higher.</strong> The total is 20, so the mean is 5. The two middle values are both 3, making the median 3.</p></details>
<details><summary>A survey only asks library visitors about campus study spaces. Who might it miss?</summary>
<p><strong>Students who study elsewhere.</strong> Sampling only library visitors can overstate demand for the library. Include students from other locations and online classes.</p></details>
<details><summary>Students who attend more tutorials score higher. Does this prove the tutorials caused the difference?</summary>
<p><strong>No.</strong> Prior preparation could influence both attendance and marks. Compare similar groups and consider other explanations before claiming a cause.</p></details>
<a href="#topics">Back to topics</a></section>
<section aria-labelledby="computing">
<h2 id="computing" tabindex="-1">Computing</h2>
<details><summary>A help desk uses a first-in, first-out queue. Asha joins, then Ben. After one person is served, Lina joins. Who is next?</summary>
<p><strong>Ben.</strong> Asha left first. Lina joined behind Ben, who was already waiting.</p></details>
<details><summary>A sorted list has 64 possible matches. How many exact halvings leave one candidate?</summary>
<p><strong>Six.</strong> The number of candidates falls from 64 to 32, 16, 8, 4, 2 and finally 1. You may still need to check that candidate.</p></details>
<details><summary>A student can register for many units. Each unit has many students. Where should you store a registration date?</summary>
<p><strong>On the enrolment record.</strong> The date belongs to the link between a student and a unit. Include the term to distinguish repeat enrolments.</p></details>
<a href="#topics">Back to topics</a></section>
<section aria-labelledby="business">
<h2 id="business" tabindex="-1">Campus business</h2>
<details><summary>A club prints 50 tickets for KSh 20 each. It sells 40 at KSh 50 each. What is left after printing?</summary>
<p><strong>KSh 1,000.</strong> The club took in KSh 2,000 and spent KSh 1,000 printing all 50 tickets, including the unsold ones.</p></details>
<details><summary>A stall costs KSh 600 for the day. A juice costs KSh 30 to make and sells for KSh 50. How many sales cover all costs?</summary>
<p><strong>30 juices.</strong> Each sale contributes KSh 20 towards the stall. Divide KSh 600 by KSh 20.</p></details>
<details><summary>A society budgets KSh 4,000 for transport and spends KSh 4,600. By what percentage did it exceed the budget?</summary>
<p><strong>15%.</strong> Divide the KSh 600 overspend by the original KSh 4,000 budget and multiply by 100.</p></details>
<a href="#topics">Back to topics</a></section>
<footer><p>Reconnect for your planner, study cards, campus posts and orders. Check your orders before repeating a payment.</p>
<a href="/campus">Retry Student hub</a></footer>
</main></body></html>`;

// Only the embedded, public document changes. No page reload, cache migration
// or forced takeover of uncontrolled clients is needed to replace the quiz.
self.addEventListener("install", (event) => event.waitUntil(self.skipWaiting()));

self.addEventListener("message", (event) => {
  if (event.data === "practice-status" && event.ports.length === 1) {
    event.ports[0].postMessage({ questions: quiz.split("<details>").length - 1 });
  }
});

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
