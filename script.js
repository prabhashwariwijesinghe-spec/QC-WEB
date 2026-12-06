const academyCourses = [
  {
    title: "Basic Cake Diploma — Level 1",
    category: "LEVEL 01",
    description: "Build baking fundamentals through hands-on, in-person classes.",
    image: "https://images.unsplash.com/photo-1578985545062-69928b1d9587?auto=format&fit=crop&w=800&q=82",
    imageAlt: "A decorated celebration cake",
    duration: "Duration on request",
    method: "Physical classes only",
  },
  {
    title: "Advanced Certificate in Cake Artistry & Decoration",
    category: "LEVEL 02",
    description: "Develop cake artistry and decoration through structured online classes.",
    image: "https://images.unsplash.com/photo-1535141192574-5d4897c12636?auto=format&fit=crop&w=800&q=82",
    imageAlt: "A cake decorated with berries and careful detail",
    duration: "Duration on request",
    method: "Online classes only",
  },
  {
    title: "Higher Diploma — Level 3",
    category: "LEVEL 03",
    description: "Course structure and enrollment information will be shared when confirmed by the academy.",
    image: "https://images.unsplash.com/photo-1602351447937-745cb720612f?auto=format&fit=crop&w=800&q=82",
    imageAlt: "A thoughtfully finished cake",
    duration: "Details coming soon",
    method: "Enrollment not open",
  },
];

const academyBranches = window.QC_ACADEMY_BRANCHES.slice(1);
const mainBranch = window.QC_ACADEMY_BRANCHES[0];
const originalGallery = [
  { title: "Celebrating a milestone", category: "Academy Events", image: "assets/graduation-01.jpeg", alt: "The academy's 2026 graduation ceremony diploma beside a celebratory bouquet" },
  { title: "A diploma to remember", category: "Academy Events", image: "assets/graduation-02.jpeg", alt: "The academy's 2026 graduation diploma resting on a table" },
  { title: "A graduate receives a diploma", category: "Academy Events", image: "assets/graduation-03.jpeg", alt: "A graduating student holding an academy diploma" },
  { title: "A little celebration", category: "Cake Creations", image: "https://images.unsplash.com/photo-1578985545062-69928b1d9587?auto=format&fit=crop&w=1100&q=83", alt: "An elegant celebration cake" },
  { title: "Layers worth sharing", category: "Student Projects", image: "https://images.unsplash.com/photo-1571115177098-24ec42ed204d?auto=format&fit=crop&w=1000&q=83", alt: "A decorated cake made for a special occasion" },
  { title: "Details make the difference", category: "Cake Decorating", image: "https://images.unsplash.com/photo-1602351447937-745cb720612f?auto=format&fit=crop&w=1000&q=83", alt: "A cake finished with decorative detail" },
  { title: "Made with care", category: "Baking Activities", image: "https://images.unsplash.com/photo-1486427944299-d1955d23e34d?auto=format&fit=crop&w=1100&q=83", alt: "Handmade cupcakes decorated with care" },
  { title: "A moment to celebrate", category: "Academy Events", image: "https://images.unsplash.com/photo-1464349095431-e9a21285b5f3?auto=format&fit=crop&w=1000&q=83", alt: "A beautiful cake for a special moment" },
  { title: "The sweetest finishing touch", category: "Special Moments", image: "https://images.unsplash.com/photo-1558301211-0d8c8ddee6ec?auto=format&fit=crop&w=1000&q=83", alt: "A close-up of a handcrafted cake" },
];

const starterGraduationPhotos = [
  { image: "assets/graduation-01.jpeg", alt: "The academy's 2026 graduation ceremony diploma beside a celebratory bouquet" },
  { image: "assets/graduation-02.jpeg", alt: "The academy's 2026 graduation diploma resting on a table" },
  { image: "assets/graduation-03.jpeg", alt: "A graduating student holding an academy diploma" },
];

const DB_NAME = "queens-cake-academy";
const DB_VERSION = 1;
const EDIT_KEY = "queens-cake-edits-v2";
const DEFAULT_EMAIL = "";
const ACADEMY_PHONE = "0705385624";
const DEFAULT_WHATSAPP = "0707553410";
const ACADEMY_SOCIAL_SEARCH = "The Queen Of Cake's Academy";

function openMediaDatabase() {
  return new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) {
      reject(new Error("This browser does not support local photo storage."));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains("assets")) {
        request.result.createObjectStore("assets", { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Unable to open local photo storage."));
  });
}

async function getSavedAssets() {
  const database = await openMediaDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction("assets", "readonly");
    const request = transaction.objectStore("assets").getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Unable to load saved photos."));
    transaction.oncomplete = () => database.close();
    transaction.onerror = () => {
      database.close();
      reject(transaction.error || new Error("Unable to load saved photos."));
    };
  });
}

async function saveAsset(asset) {
  const database = await openMediaDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction("assets", "readwrite");
    transaction.objectStore("assets").put(asset);
    transaction.oncomplete = () => { database.close(); resolve(); };
    transaction.onerror = () => { database.close(); reject(transaction.error || new Error("Unable to save this image.")); };
    transaction.onabort = () => { database.close(); reject(transaction.error || new Error("Photo storage is full or unavailable.")); };
  });
}

async function deleteAllSavedAssets() {
  const database = await openMediaDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction("assets", "readwrite");
    transaction.objectStore("assets").clear();
    transaction.oncomplete = () => { database.close(); resolve(); };
    transaction.onerror = () => { database.close(); reject(transaction.error || new Error("Unable to clear saved images.")); };
  });
}

function readEditableCopy() {
  try {
    return JSON.parse(localStorage.getItem(EDIT_KEY) || "{}");
  } catch {
    return {};
  }
}

function saveEditableCopy(edits) {
  try {
    localStorage.setItem(EDIT_KEY, JSON.stringify(edits));
    return true;
  } catch {
    return false;
  }
}

function restoreEditableCopy() {
  const saved = readEditableCopy();
  document.querySelectorAll("[data-editable]").forEach((element, index) => {
    if (typeof saved[index] === "string") element.textContent = saved[index];
    element.dataset.editKey = String(index);
  });
}

function renderCourses() {
  const grid = document.getElementById("course-grid");
  grid.innerHTML = academyCourses.map((course, index) => `
    <article class="course-card">
      <div class="course-photo"><img src="${course.image}" alt="${course.imageAlt}" loading="lazy"><span class="course-level">${course.category}</span></div>
      <div class="course-info">
        <h3 data-editable>${course.title}</h3>
        <p data-editable>${course.description}</p>
        <div class="course-meta"><span data-editable>${course.duration}</span><span data-editable>${course.method}</span></div>
        ${course.category === "LEVEL 01" || course.category === "LEVEL 02"
          ? `<a class="course-link" href="lms.html?course=${course.category === "LEVEL 01" ? "level-01" : "level-02"}#student-application" data-course-link="${index}">Apply for ${course.category} <span>↗</span></a>`
          : '<span class="course-link course-link-disabled" aria-disabled="true">Enrollment details coming soon</span>'}
      </div>
    </article>
  `).join("");
  grid.querySelectorAll("[data-course-link]").forEach((link) => {
    link.addEventListener("click", () => {
      const courseSelect = document.querySelector('select[name="course"]');
      courseSelect.value = academyCourses[Number(link.dataset.courseLink)].title;
      courseSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });
  });
  restoreEditableCopy();
}

function configureRegistrationCourses() {
  const courseSelect = document.querySelector('#registration-form [name="course"]');
  const methodSelect = document.querySelector('#registration-form [name="method"]');
  const availableCourses = academyCourses.filter((course) =>
    course.category === "LEVEL 01" || course.category === "LEVEL 02"
  );
  courseSelect.innerHTML = '<option value="" disabled selected>Select a course</option>' +
    availableCourses.map((course) =>
      `<option value="${course.title}">${course.title}</option>`
    ).join("");

  const updateMethod = () => {
    const course = availableCourses.find((item) => item.title === courseSelect.value);
    if (!course) {
      methodSelect.innerHTML = '<option value="" disabled selected>Select a course first</option>';
      methodSelect.disabled = true;
      return;
    }

    methodSelect.innerHTML = `<option value="${course.method}">${course.method}</option>`;
    methodSelect.disabled = false;
  };

  courseSelect.addEventListener("change", updateMethod);
  updateMethod();
}

function renderBranches() {
  const grid = document.getElementById("branch-grid");
  grid.innerHTML = `
    <article class="branch-card branch-card-main">
      <span class="branch-number">HEAD OFFICE &nbsp; / &nbsp; MAIN BRANCH</span>
      <h3 data-editable>${mainBranch}</h3>
      <p class="branch-address" data-editable>Our main branch. Contact us for the address and class availability.</p>
      <div class="branch-contact"><span>Course information</span><a href="#contact">Get in touch ↗</a></div>
    </article>
    ${academyBranches.map((branch, index) => `
      <article class="branch-card">
        <span class="branch-number">${String(index + 1).padStart(2, "0")} &nbsp; / &nbsp; CAMPUS</span>
        <h3 data-editable>${branch}</h3>
        <p class="branch-address" data-editable>Contact us for address and class availability.</p>
        <div class="branch-contact"><span>Course information</span><a href="#contact">Get in touch ↗</a></div>
      </article>
    `).join("")}
  `;
  const select = document.querySelector('select[name="branch"]');
  select.innerHTML = '<option value="" disabled selected>Select a branch</option>' +
    [mainBranch, ...academyBranches].map((branch) => `<option>${branch}</option>`).join("");
  const allLinks = [...grid.querySelectorAll("a[href='#contact']")];
  allLinks.forEach((link) => {
    link.addEventListener("click", () => {
      const branchName = link.closest(".branch-card").querySelector("h3").textContent.trim();
      document.querySelector('select[name="branch"]').value = branchName;
    });
  });
  restoreEditableCopy();
}

function updateFilterCounts() {
  document.querySelectorAll(".filter-chip").forEach((chip) => {
    const category = chip.dataset.filter;
    if (category === "All") {
      chip.innerHTML = `All work <span>${String(document.querySelectorAll(".gallery-item").length).padStart(2, "0")}</span>`;
    } else {
      const count = document.querySelectorAll(`.gallery-item[data-category="${CSS.escape(category)}"]`).length;
      chip.innerHTML = `${category.replace("Cake ", "Cake ")}${count ? ` <span>${String(count).padStart(2, "0")}</span>` : ""}`;
    }
  });
}

function renderGallery(filter = document.querySelector(".filter-chip.is-active")?.dataset.filter || "All") {
  const grid = document.getElementById("gallery-grid");
  const gallery = [...originalGallery, ...window.academyUserGallery];
  const visible = filter === "All" ? gallery : gallery.filter((item) => item.category === filter);
  if (!visible.length) {
    grid.innerHTML = '<div class="gallery-empty">There are no photos in this collection yet.<br>Choose “Manage site” to add your academy photos.</div>';
  } else {
    grid.innerHTML = visible.map((item, index) => `
      <button class="gallery-item" type="button" data-gallery-index="${index}" data-category="${item.category}">
        <img src="${item.image}" alt="${item.alt}" loading="lazy">
        <span class="gallery-item-caption">${item.title}<span aria-hidden="true">↗</span></span>
      </button>
    `).join("");
    grid.querySelectorAll(".gallery-item").forEach((button, index) => {
      button.addEventListener("click", () => openLightbox(visible, index));
    });
  }
  updateFilterCounts();
}

function renderGraduationSlider() {
  const slider = document.getElementById("grad-slider");
  const photos = window.academyUserGraduation.length
    ? window.academyUserGraduation
    : starterGraduationPhotos;
  slider.innerHTML = photos.map((photo, index) => `
    <div class="grad-slide${index === 0 ? " is-active" : ""}" data-slide-index="${index}">
      <img src="${photo.image}" alt="${photo.alt}" loading="lazy">
    </div>
  `).join("");
  slider.dataset.count = String(photos.length);
  slider.dataset.active = "0";
  updateSlideCount();
}

function updateSlideCount() {
  const slider = document.getElementById("grad-slider");
  const total = Number(slider.dataset.count) || 0;
  const active = Number(slider.dataset.active) || 0;
  document.getElementById("slider-count").textContent =
    `${String(total ? active + 1 : 0).padStart(2, "0")} / ${String(total).padStart(2, "0")}`;
}

function moveGraduationSlide(direction) {
  const slider = document.getElementById("grad-slider");
  const slides = [...slider.querySelectorAll(".grad-slide")];
  if (slides.length < 2) return;
  const next = (Number(slider.dataset.active) + direction + slides.length) % slides.length;
  slides.forEach((slide, index) => slide.classList.toggle("is-active", index === next));
  slider.dataset.active = String(next);
  updateSlideCount();
}

let lightboxItems = [];
let lightboxIndex = 0;

function openLightbox(items, index) {
  lightboxItems = items;
  lightboxIndex = index;
  updateLightbox();
  document.getElementById("lightbox").showModal();
  document.body.classList.add("dialog-open");
}

function updateLightbox() {
  const item = lightboxItems[lightboxIndex];
  if (!item) return;
  const image = document.getElementById("lightbox-image");
  image.src = item.image;
  image.alt = item.alt;
  document.getElementById("lightbox-caption").textContent = item.title || "Graduation memories";
}

function moveLightbox(direction) {
  if (!lightboxItems.length) return;
  lightboxIndex = (lightboxIndex + direction + lightboxItems.length) % lightboxItems.length;
  updateLightbox();
}

function registerEditableElements() {
  const elements = [...document.querySelectorAll("[data-editable]")];
  elements.forEach((element, index) => {
    element.dataset.editKey = String(index);
    element.addEventListener("input", () => {
      const edits = readEditableCopy();
      edits[element.dataset.editKey] = element.textContent.trim();
      if (!saveEditableCopy(edits)) {
        showManagerStatus("This edit could not be saved. Check available browser storage.");
      }
    });
  });
  restoreEditableCopy();
}

function setEditorEnabled(enabled) {
  document.body.classList.toggle("editing-content", enabled);
  document.querySelectorAll("[data-editable]").forEach((element) => {
    element.contentEditable = enabled ? "true" : "false";
    element.setAttribute("aria-label", enabled ? "Editable academy content" : "");
  });
  document.getElementById("editor-toggle").textContent = enabled ? "Finish editing" : "Turn on text editing";
}

function showManagerStatus(message) {
  document.getElementById("upload-status").textContent = message;
}

async function importImages(fileList, kind, category) {
  const files = [...fileList];
  if (!files.length) return;
  const status = document.getElementById("upload-status");
  const maxBytes = 12 * 1024 * 1024;
  const accepted = files.filter((file) => file.type.startsWith("image/") && file.size <= maxBytes);
  const rejectedCount = files.length - accepted.length;
  if (!accepted.length) {
    showManagerStatus(`Choose image files under 12 MB each.${rejectedCount ? ` ${rejectedCount} file(s) were skipped.` : ""}`);
    return;
  }
  status.textContent = `Saving ${accepted.length} photo${accepted.length === 1 ? "" : "s"}…`;
  try {
    for (const file of accepted) {
      const id = `${kind}-${crypto.randomUUID?.() || `${Date.now()}-${Math.random()}`}`;
      await saveAsset({
        id,
        kind,
        category: kind === "gallery" ? category : undefined,
        title: kind === "graduation" ? file.name.replace(/\.[^.]+$/, "") : file.name.replace(/\.[^.]+$/, ""),
        alt: kind === "graduation" ? "Academy graduation photograph" : "Academy cake and student photograph",
        blob: file,
        savedAt: Date.now(),
      });
    }
    await loadAssets();
    status.textContent = `${accepted.length} photo${accepted.length === 1 ? "" : "s"} added.${rejectedCount ? ` ${rejectedCount} unsupported or oversized file(s) skipped.` : ""}`;
  } catch (error) {
    status.textContent = `${error.message || "Image storage failed."} Try fewer or smaller images.`;
  }
}

async function loadAssets() {
  const assets = await getSavedAssets();
  window.academyUserGallery = assets.filter((asset) => asset.kind === "gallery").map((asset) => ({
    title: asset.title,
    alt: asset.alt,
    category: asset.category,
    image: URL.createObjectURL(asset.blob),
  }));
  window.academyUserGraduation = assets.filter((asset) => asset.kind === "graduation").map((asset) => ({
    title: asset.title,
    alt: asset.alt,
    image: URL.createObjectURL(asset.blob),
  }));
  const logo = assets.find((asset) => asset.kind === "logo");
  for (const logoElement of document.querySelectorAll(".brand-logo")) {
    if (logo) {
      if (logoElement.dataset.objectUrl) URL.revokeObjectURL(logoElement.dataset.objectUrl);
      const url = URL.createObjectURL(logo.blob);
      logoElement.src = url;
      logoElement.dataset.objectUrl = url;
      logoElement.hidden = false;
      logoElement.nextElementSibling.hidden = true;
    } else {
      logoElement.hidden = false;
      logoElement.nextElementSibling.hidden = false;
    }
  }
  renderGallery();
  renderGraduationSlider();
}

function formatPhone(phone) {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 7) return null;
  return digits;
}

function configureContactLinks() {
  document.querySelectorAll('[data-contact="phone"]').forEach((link) => {
    link.href = `tel:+94${ACADEMY_PHONE.replace(/\D/g, "").replace(/^0/, "")}`;
    link.textContent = ACADEMY_PHONE;
  });
  const whatsapp = formatPhone(DEFAULT_WHATSAPP);
  const whatsappUrl = whatsapp ? `https://wa.me/94${whatsapp.replace(/^0/, "")}` : "https://wa.me/";
  document.querySelectorAll("#contact-whatsapp, #footer-whatsapp, [data-contact=whatsapp]").forEach((link) => {
    link.href = whatsappUrl;
  });
  document.querySelectorAll('[data-contact="email"]').forEach((link) => {
    link.href = DEFAULT_EMAIL ? `mailto:${DEFAULT_EMAIL}` : whatsappUrl;
    link.textContent = DEFAULT_EMAIL || "Email details on request · WhatsApp ↗";
  });
  const facebookUrl = `https://www.facebook.com/search/top?q=${encodeURIComponent(ACADEMY_SOCIAL_SEARCH)}`;
  const tiktokUrl = `https://www.tiktok.com/search?q=${encodeURIComponent(ACADEMY_SOCIAL_SEARCH)}`;
  document.querySelectorAll('[data-contact="facebook"]').forEach((link) => { link.href = facebookUrl; });
  document.querySelectorAll('[data-contact="tiktok"]').forEach((link) => { link.href = tiktokUrl; });
}

function configureForm() {
  const form = document.getElementById("registration-form");
  const status = document.getElementById("form-status");
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    status.textContent = "";
    if (!form.reportValidity()) return;
    const data = Object.fromEntries(new FormData(form).entries());
    const message = encodeURIComponent(
      `Full name: ${data.name}\nWhatsApp: ${data.whatsapp}\nEmail: ${data.email}\nPreferred course: ${data.course}\nPreferred branch: ${data.branch}\nLearning method: ${data.method}\nMessage: ${data.message || "No additional message"}`
    );
    const whatsapp = formatPhone(DEFAULT_WHATSAPP);
    if (!whatsapp) {
      status.textContent = "WhatsApp contact details are not configured. Please contact the academy directly.";
      return;
    }
    window.open(`https://wa.me/94${whatsapp.replace(/^0/, "")}?text=${message}`, "_blank", "noopener,noreferrer");
    status.textContent = "Your enquiry is ready in WhatsApp. Send the message there to complete your registration. If WhatsApp didn't open, use the contact button below.";
  });
}

function initNavigation() {
  const toggle = document.querySelector(".menu-toggle");
  const nav = document.querySelector(".main-nav");
  toggle.addEventListener("click", () => {
    const open = toggle.getAttribute("aria-expanded") !== "true";
    toggle.setAttribute("aria-expanded", String(open));
    toggle.setAttribute("aria-label", open ? "Close navigation" : "Open navigation");
    nav.classList.toggle("is-open", open);
  });
  nav.querySelectorAll("a").forEach((link) => link.addEventListener("click", () => {
    toggle.setAttribute("aria-expanded", "false");
    toggle.setAttribute("aria-label", "Open navigation");
    nav.classList.remove("is-open");
  }));
}

function initManager() {
  const dialog = document.getElementById("media-dialog");
  document.querySelectorAll("[data-open-manager]").forEach((button) => {
    button.addEventListener("click", () => {
      dialog.showModal();
      document.body.classList.add("dialog-open");
    });
  });
  document.querySelector(".dialog-close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (event) => { if (event.target === dialog) dialog.close(); });
  dialog.addEventListener("close", () => document.body.classList.remove("dialog-open"));
  document.querySelectorAll(".manager-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      document.querySelectorAll(".manager-tab").forEach((item) => {
        const active = item === tab;
        item.classList.toggle("is-active", active);
        item.setAttribute("aria-selected", String(active));
      });
      document.getElementById("photos-panel").hidden = tab.dataset.tab !== "photos";
      document.getElementById("content-panel").hidden = tab.dataset.tab !== "content";
    });
  });
  document.getElementById("logo-upload").addEventListener("change", async (event) => {
    const file = event.target.files[0];
    if (!file) return;
    if (!file.type.startsWith("image/") || file.size > 12 * 1024 * 1024) {
      showManagerStatus("Choose a logo image under 12 MB.");
      event.target.value = "";
      return;
    }
    try {
      await saveAsset({ id: "official-logo", kind: "logo", blob: file });
      await loadAssets();
      showManagerStatus("Official logo updated. Your original image is displayed as uploaded.");
    } catch (error) {
      showManagerStatus(`${error.message || "Unable to save logo."} Try a smaller image.`);
    }
    event.target.value = "";
  });
  document.getElementById("gallery-upload").addEventListener("change", async (event) => {
    await importImages(event.target.files, "gallery", document.getElementById("upload-category").value);
    event.target.value = "";
  });
  document.getElementById("graduation-upload").addEventListener("change", async (event) => {
    await importImages(event.target.files, "graduation");
    event.target.value = "";
  });
  document.getElementById("editor-toggle").addEventListener("click", () => {
    setEditorEnabled(!document.body.classList.contains("editing-content"));
  });
  document.getElementById("clear-edits").addEventListener("click", () => {
    try {
      localStorage.removeItem(EDIT_KEY);
      window.location.reload();
    } catch {
      showManagerStatus("Unable to reset saved text changes. Check browser storage.");
    }
  });
}

function initGallery() {
  document.querySelectorAll(".filter-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      document.querySelectorAll(".filter-chip").forEach((item) => item.classList.toggle("is-active", item === chip));
      renderGallery(chip.dataset.filter);
    });
  });
  document.querySelectorAll("[data-slide]").forEach((button) => {
    button.addEventListener("click", () => moveGraduationSlide(Number(button.dataset.slide)));
  });
  const lightbox = document.getElementById("lightbox");
  lightbox.querySelector(".lightbox-close").addEventListener("click", () => lightbox.close());
  lightbox.querySelector(".lightbox-prev").addEventListener("click", () => moveLightbox(-1));
  lightbox.querySelector(".lightbox-next").addEventListener("click", () => moveLightbox(1));
  lightbox.addEventListener("click", (event) => { if (event.target === lightbox) lightbox.close(); });
  lightbox.addEventListener("close", () => document.body.classList.remove("dialog-open"));
  lightbox.addEventListener("cancel", () => document.body.classList.remove("dialog-open"));
  lightbox.addEventListener("keydown", (event) => {
    if (event.key === "ArrowRight") moveLightbox(1);
    if (event.key === "ArrowLeft") moveLightbox(-1);
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") setEditorEnabled(false);
  });
}

async function init() {
  window.academyUserGallery = [];
  window.academyUserGraduation = [];
  document.getElementById("current-year").textContent = String(new Date().getFullYear());
  renderCourses();
  configureRegistrationCourses();
  renderBranches();
  restoreEditableCopy();
  registerEditableElements();
  configureContactLinks();
  configureForm();
  initNavigation();
  initManager();
  initGallery();
  try {
    await loadAssets();
  } catch (error) {
    showManagerStatus(error.message || "Photo storage is unavailable in this browser.");
    renderGallery();
    renderGraduationSlider();
  }
}

init();
