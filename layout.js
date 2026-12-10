/* Shared header + footer for the inner pages. To switch a page on, set ready:true. */
(() => {
  const NEW = "https://konceptphilosophy.com/";
  const WA = "https://wa.me/919826423145?text=";
  const R = {
    home:{t:"Home",p:"index.html",ready:1},
    about:{t:"About Us",p:"about.html",ready:1},
    who:{t:"Who We Help",p:"index.html#who",ready:1},
    insurance:{t:"Insurance",p:"insurance.html",ready:1},
    loan:{t:"Loans",fb:WA+"Hi%20Koncept%20Philosophy%2C%20I%27d%20like%20to%20know%20more%20about%20your%20loan%20services."},
    equity:{t:"Equity",p:"equity-advisory.html",ready:1},
    "nri-corner":{t:"NRI Corner",p:"nri-corner.html",ready:1},
    taxation:{t:"Taxation",p:"taxation.html",ready:1},
    "fixed-deposit":{t:"Fixed Deposit",p:"fixed-deposit.html",ready:1},
    contact:{t:"Contact Us",fb:"index.html#contact"},
    privacy:{t:"Privacy Policy",fb:NEW+"privacy-policy.html"},
    commission:{t:"Commission Disclosures",p:"commission-disclosures.html",ready:1},
    conduct:{t:"Code of Conduct",fb:NEW+"assets/AMFI_Code-of-Conduct.pdf"},
  };
  const G = { services:["insurance","loan","equity","nri-corner","taxation","fixed-deposit"] };
  const page = document.body.dataset.page;
  const href = (e) => (e.ready ? e.p : e.fb);
  const a = (k, cls = "") => {
    const e = R[k], h = href(e), ext = h && /^https?:/.test(h);
    return h ? `<a href="${h}"${ext ? ' target="_blank" rel="noopener"' : ""}${k === page ? ' class="active" aria-current="page"' : ""}${cls ? ` data-c="${cls}"` : ""}>${e.t}</a>`
             : "";
  };
  if (!document.querySelector('link[rel="icon"]')) {
    const ic = document.createElement("link");
    ic.rel = "icon"; ic.type = "image/png"; ic.href = "logo.png";
    document.head.appendChild(ic);
  }
  const dd = (label, keys, key) => `<li class="dd"><button type="button" class="dd-btn${keys.includes(page) ? " active" : ""}" aria-expanded="false">${label}<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 4.5l4 4 4-4"/></svg></button><div class="dd-menu">${keys.map((k) => a(k)).join("")}</div></li>`;
  const logo = (cls) => `<a href="index.html" class="logo ${cls}" aria-label="Koncept Philosophy home"><img src="logo.png" alt="Koncept Philosophy — Where Strategy Meets Trust" class="logo-img${cls ? " foot-logo-img" : ""}"></a>`;

  document.body.insertAdjacentHTML("afterbegin", `
<a class="skip" href="#main">Skip to content</a>
<header id="nav" class="nav on-dark"><div class="nav-inner">
  ${logo("")}
  <nav aria-label="Primary"><ul id="nav-links">
    <li>${a("home")}</li><li>${a("about")}</li><li>${a("who")}</li>${dd("Services", G.services)}<li>${a("commission")}</li><li>${a("contact")}</li>
  </ul></nav>
  <div class="nav-cta">
    <a href="index.html#contact" class="btn btn-primary btn-sm">Start Investing</a>
    <button id="menu-btn" class="menu-btn" aria-label="Open menu" aria-expanded="false" aria-controls="mobile-menu"><span></span><span></span></button>
  </div>
</div>
<div id="mobile-menu" class="mobile-menu" hidden>
  ${a("home")}${a("about")}${a("who")}<b>Services</b>${G.services.map((k) => a(k)).join("")}${a("commission")}${a("contact")}
  <a href="index.html#contact" class="btn btn-primary">Start Investing</a>
</div></header>`);

  document.body.insertAdjacentHTML("beforeend", `
<footer class="footer"><div class="container">
  <div class="foot-grid">
    <div class="foot-brand">${logo("light")}
      <p>Where your financial journey goes beyond numbers, aligning with your dreams, goals and aspirations.</p></div>
    <nav aria-label="Quick links"><h4>Quick links</h4>${["home", "about", "who", "commission", "contact"].map((k) => a(k)).join("")}</nav>
    <nav aria-label="Services"><h4>Our services</h4>${G.services.map((k) => a(k)).join("")}</nav>
    <div><h4>Get in touch</h4><p><a href="tel:+919826423145">+91 98264 23145</a></p><p><a href="mailto:konceptphilosophy@gmail.com">konceptphilosophy@gmail.com</a></p><p><a href="${WA}Hi%20Koncept%20Philosophy%2C%20I%27d%20like%20to%20talk%20about%20my%20investments." target="_blank" rel="noopener">Chat on WhatsApp</a></p><p>B-15 Triveni Apartment, Ground Floor, Opp. Lake City Hospital, Bhopal 462011</p></div>
  </div>
  <p class="arn"><strong>AMFI Registered Mutual Fund Distributor</strong> · ARN-356395</p>
  <div class="disclaimer"><strong>Risk disclaimer.</strong> Mutual fund investments are subject to market risks. Please read the scheme information and other related documents carefully before investing. Past performance is not indicative of future returns. Please consider your specific investment requirements before choosing a fund or designing a portfolio. Koncept Philosophy makes no warranties or representations, express or implied, on products offered through its platform and accepts no liability for any damages or losses in connection with the use of, or reliance on, its products or related services. Investments in securities markets are subject to market risks; read all the related documents carefully before investing. This website is for information only and does not constitute investment advice.</div>
  <div class="foot-bottom"><span>© ${new Date().getFullYear()} Koncept Philosophy. All rights reserved.</span>
  <span>${["privacy", "commission", "conduct"].map((k) => a(k)).join(" · ")}</span></div>
</div></footer>`);

  const $ = (s) => document.querySelector(s), nav = $("#nav"), hero = $(".sub-hero");
  const theme = () => { const dark = !hero || scrollY < hero.offsetHeight - 90; nav.classList.toggle("on-dark", dark); nav.classList.toggle("on-light", !dark); };
  addEventListener("scroll", theme, { passive: true }); addEventListener("resize", theme); theme();
  const mb = $("#menu-btn"), mm = $("#mobile-menu");
  mb.addEventListener("click", () => { mm.hidden = !mm.hidden; mb.setAttribute("aria-expanded", !mm.hidden); });
  document.querySelectorAll(".dd-btn").forEach((b) => b.addEventListener("click", () => {
    const o = b.getAttribute("aria-expanded") === "true";
    document.querySelectorAll(".dd-btn").forEach((x) => x.setAttribute("aria-expanded", "false"));
    b.setAttribute("aria-expanded", !o);
  }));
  addEventListener("click", (e) => { if (!e.target.closest(".dd")) document.querySelectorAll(".dd-btn").forEach((x) => x.setAttribute("aria-expanded", "false")); });
  const io = new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && (e.target.classList.add("in"), io.unobserve(e.target))), { threshold: .12 });
  document.querySelectorAll("[data-reveal]").forEach((el) => io.observe(el));
})();
