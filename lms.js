const LMS_BUCKET = "payment-slips";
const COURSE_NOTES_BUCKET = "course-notes";
const LEGACY_LMS_BUCKET = "payment-proofs";
const MAX_PROOF_SIZE = 5 * 1024 * 1024;
const allowedProofTypes = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
const COURSE_NAMES = {
  "level-01": "Basic Cake Diploma — Level 1",
  "level-02": "Advanced Certificate in Cake Artistry & Decoration — Level 2",
};
const PROOF_TYPE_BY_EXTENSION = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  pdf: "application/pdf",
};
const callbackSearchParams = new URLSearchParams(window.location.search);
const callbackHashParams = new URLSearchParams(window.location.hash.slice(1));
const callbackUrlType = callbackSearchParams.get("type") || callbackHashParams.get("type") || "";
const callbackAccessToken = callbackHashParams.get("access_token") || callbackSearchParams.get("access_token");
const callbackRefreshToken = callbackHashParams.get("refresh_token") || callbackSearchParams.get("refresh_token");
const callbackTokenHash = callbackSearchParams.get("token_hash") || callbackHashParams.get("token_hash");
const callbackCode = callbackSearchParams.get("code");
const callbackUrlError = callbackSearchParams.get("error_code") || callbackHashParams.get("error_code") ||
  callbackSearchParams.get("error") || callbackHashParams.get("error") || "";
const hasCallbackPayload = Boolean(callbackAccessToken || callbackRefreshToken || callbackTokenHash || callbackCode || callbackUrlError);
const passwordSetupCallback = (() => {
  if (callbackUrlType === "recovery" || callbackUrlType === "password_recovery" ||
      callbackSearchParams.get("auth") === "recovery") return "recovery";
  if (callbackUrlType === "invite" || callbackSearchParams.get("auth") === "invite") return "invite";
  if (callbackAccessToken || callbackTokenHash || callbackCode || callbackUrlError) return "invite";
  return "";
})();
const portalConfig = window.QC_LMS_CONFIG || {};
const configured = Boolean(portalConfig.supabaseUrl && portalConfig.supabasePublishableKey);
const supabaseClient = configured && window.supabase?.createClient
  ? window.supabase.createClient(portalConfig.supabaseUrl, portalConfig.supabasePublishableKey, {
    auth: {
      flowType: "pkce",
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: true,
      storageKey: "qc-academy-lms-auth",
    },
  })
  : null;

let currentUser = null;
let currentProfile = null;
let currentApplicationId = null;
let currentApplicationBucket = null;
let currentApplicationPaymentPath = null;
let currentApplications = [];
let currentMonthlyPayments = [];
let pendingPhoneConfirmation = null;
let callbackSession = null;
let callbackAuthEvent = "not received";
let callbackSessionResolver = null;
let callbackCachedSessionIgnored = false;

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

function setStatus(id, message) {
  document.getElementById(id).textContent = message;
}

function initPortalTheme() {
  const toggle = document.querySelector("[data-theme-toggle]");
  const themeColor = document.querySelector('meta[name="theme-color"]');
  if (!toggle) return;

  function applyTheme(theme, persist) {
    const isDark = theme === "dark";
    document.documentElement.dataset.theme = isDark ? "dark" : "light";
    if (themeColor) themeColor.content = isDark ? "#171514" : "#f7f5f2";

    const label = isDark ? "Day mode" : "Night mode";
    toggle.querySelector("[data-theme-icon]").textContent = isDark ? "☼" : "☾";
    toggle.querySelector("[data-theme-label]").textContent = label;
    toggle.setAttribute("aria-label", `Switch to ${isDark ? "day" : "night"} mode`);
    toggle.setAttribute("title", `Switch to ${isDark ? "day" : "night"} mode`);
    toggle.setAttribute("aria-pressed", String(isDark));

    if (persist) {
      try {
        window.localStorage.setItem("qc-portal-theme", isDark ? "dark" : "light");
      } catch (error) {
        console.warn("Could not save the portal theme preference.", error);
      }
    }
  }

  applyTheme(document.documentElement.dataset.theme, false);
  toggle.addEventListener("click", () => {
    const nextTheme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    applyTheme(nextTheme, true);
  });
}

function normalizeLoginPhone(value) {
  let phone = String(value || "").trim().replace(/[\s()-]/g, "");
  if (phone.startsWith("00")) phone = `+${phone.slice(2)}`;
  if (/^0\d{9}$/.test(phone)) phone = `+94${phone.slice(1)}`;
  else if (/^94\d{9}$/.test(phone)) phone = `+${phone}`;
  if (!/^\+[1-9]\d{7,14}$/.test(phone)) {
    throw new Error("Enter a valid phone number, such as 07X XXX XXXX or +94 7X XXX XXXX.");
  }
  return phone;
}

function updateCallbackDiagnostic(errorMessage = "") {
  const diagnostic = document.getElementById("auth-callback-diagnostic");
  if (!diagnostic) return;
  const origin = window.location.protocol === "file:" ? "file:// (not a supported auth origin)" : window.location.origin;
  const fields = [
    `Origin: ${origin}`,
    `Flow: ${passwordSetupCallback || "not identified"}`,
    `URL token: access ${callbackAccessToken ? "present" : "missing"}, refresh ${callbackRefreshToken ? "present" : "missing"}, token_hash ${callbackTokenHash ? "present" : "missing"}, code ${callbackCode ? "present" : "missing"}`,
    `URL type: ${callbackUrlType || "not provided"}`,
    `URL error: ${callbackUrlError || "none"}`,
    `Auth event: ${callbackAuthEvent}`,
    `Session: ${callbackSession ? "available" : callbackCachedSessionIgnored ? "cached session ignored pending callback validation" : "not available"}`,
  ];
  if (errorMessage) fields.push(`Callback error: ${errorMessage}`);
  diagnostic.textContent = fields.join(" · ");

  const submitButton = document.querySelector("#invite-password-form button[type=submit]");
  if (submitButton && passwordSetupCallback) submitButton.disabled = !callbackSession;
}

function waitForCallbackSession(timeoutMs = 6000) {
  if (callbackSession) return Promise.resolve(callbackSession);
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => {
      callbackSessionResolver = null;
      resolve(null);
    }, timeoutMs);
    callbackSessionResolver = (session) => {
      window.clearTimeout(timer);
      callbackSessionResolver = null;
      resolve(session);
    };
  });
}

async function resolveCallbackSession() {
  if (callbackSession) {
    clearAuthCallbackHash();
    updateCallbackDiagnostic();
    return callbackSession;
  }

  let callbackError = null;
  if (hasCallbackPayload) callbackSession = await waitForCallbackSession(2000);
  if (!callbackSession && hasCallbackPayload) {
    try {
      if (callbackCode) {
        const { data, error } = await supabaseClient.auth.exchangeCodeForSession(callbackCode);
        if (error) throw error;
        if (data.session) callbackSession = data.session;
      } else if (callbackTokenHash) {
        const otpType = passwordSetupCallback === "recovery" ? "recovery" : "invite";
        const { data, error } = await supabaseClient.auth.verifyOtp({
          token_hash: callbackTokenHash,
          type: otpType,
        });
        if (error) throw error;
        if (data.session) callbackSession = data.session;
      } else if (callbackAccessToken && callbackRefreshToken) {
        const { data, error } = await supabaseClient.auth.setSession({
          access_token: callbackAccessToken,
          refresh_token: callbackRefreshToken,
        });
        if (error) throw error;
        if (data.session) callbackSession = data.session;
      }
    } catch (error) {
      callbackError = error;
    }
  }

  if (!callbackSession) callbackSession = await waitForCallbackSession(hasCallbackPayload ? 6000 : 3000);
  if (!callbackSession) {
    try {
      const sessionResult = await Promise.race([
        supabaseClient.auth.getSession().then(({ data, error }) => {
          if (error) throw error;
          return data.session;
        }),
        new Promise((resolve) => window.setTimeout(() => resolve(null), 3000)),
      ]);
      if (sessionResult && !hasCallbackPayload) {
        callbackSession = sessionResult;
      } else if (sessionResult) {
        callbackCachedSessionIgnored = true;
      }
    } catch (error) {
      callbackError = callbackError || error;
    }
  }
  if (callbackSession) clearAuthCallbackHash();
  updateCallbackDiagnostic(callbackError?.message || "");
  if (!callbackSession && callbackError) throw callbackError;
  return callbackSession;
}

function clearAuthCallbackHash() {
  const cleanUrl = new URL(window.location.href);
  cleanUrl.hash = "";
  cleanUrl.searchParams.delete("access_token");
  cleanUrl.searchParams.delete("refresh_token");
  cleanUrl.searchParams.delete("code");
  cleanUrl.searchParams.delete("token_hash");
  cleanUrl.searchParams.delete("type");
  window.history.replaceState(window.history.state, "", `${cleanUrl.pathname}${cleanUrl.search}`);
}

function proofMimeType(file) {
  const reportedType = file?.type?.toLowerCase();
  if (allowedProofTypes.includes(reportedType)) return reportedType;
  const extension = String(file?.name || "").split(".").pop().toLowerCase();
  return PROOF_TYPE_BY_EXTENSION[extension] || "";
}

function setBusy(form, busy, busyText) {
  const button = form.querySelector('button[type="submit"]');
  if (!button) return;
  if (busy) {
    button.dataset.originalText = button.textContent;
    button.disabled = true;
    button.textContent = busyText;
  } else {
    button.disabled = false;
    if (button.dataset.originalText) button.innerHTML = button.dataset.originalText;
    delete button.dataset.originalText;
  }
}

function requireConfigured() {
  if (supabaseClient) return true;
  if (!window.supabase?.createClient) {
    document.getElementById("portal-error").hidden = false;
    document.getElementById("portal-error").textContent =
      "The Supabase client could not load. Check your internet connection and reload the portal.";
  }
  return false;
}

function configureBranchOptions() {
  const select = document.getElementById("branch-options");
  const branches = window.QC_ACADEMY_BRANCHES || [];
  select.innerHTML = '<option value="" disabled selected>Select your preferred branch</option>' +
    branches.map((branch) => `<option value="${escapeHTML(branch)}">${escapeHTML(branch)}</option>`).join("");
}

function selectedCourse() {
  return document.getElementById("course-options").value;
}

function getStudentVisibleApplications() {
  const hasLevelTwoApplication = currentApplications.some((application) =>
    application.course_code === "level-02"
  );
  return hasLevelTwoApplication
    ? currentApplications.filter((application) => application.course_code === "level-02")
    : currentApplications;
}

function updateApplicationCourseFields() {
  const isLevelTwo = selectedCourse() === "level-02";
  const levelTwoFields = document.getElementById("level02-fields");
  levelTwoFields.hidden = !isLevelTwo;
  levelTwoFields.querySelectorAll("input").forEach((input) => {
    input.required = isLevelTwo;
  });
  document.getElementById("level02-guidance").hidden =
    !isLevelTwo || document.getElementById("application-form").hidden;
  document.getElementById("registration-number-field").hidden = !isLevelTwo;
  document.getElementById("registration-guidance").querySelector("p").textContent = isLevelTwo
    ? "Enter the same student registration number issued during Level 01. Academy staff will use it to check your previous record."
    : "For a new Level 01 application, you do not need a registration number yet. Academy staff will provide one after your enrollment is reviewed.";
  document.getElementById("branch-label").textContent = isLevelTwo
    ? "Branch attended for Level 01"
    : "Preferred branch";
  document.getElementById("course-mode-guidance").textContent = isLevelTwo
    ? "Level 02 classes are online. Live class links and recordings appear here after staff publishes them."
    : "Level 01 classes are physical only at your selected branch. Online classes and class recordings are not provided for this level.";
  const studentIdInput = document.querySelector('#application-form [name="student_id"]');
  studentIdInput.required = isLevelTwo;
  studentIdInput.disabled = !isLevelTwo;
  studentIdInput.placeholder = isLevelTwo
    ? "Enter the same registration number issued during Level 01"
    : "Enter your Level 01 registration number";
  if (isLevelTwo && !currentApplicationId && !studentIdInput.value) {
    const levelOneApplication = currentApplications.find((application) =>
      application.course_code === "level-01" && application.student_id
    );
    if (levelOneApplication) studentIdInput.value = levelOneApplication.student_id;
  }
  const submitButton = document.querySelector("#application-form button[type=submit]");
  submitButton.disabled = false;
  submitButton.textContent = currentApplicationId ? "Update my application" : "Submit course application";
}

function syncApplicationForm() {
  const applicationForm = document.getElementById("application-form");
  const hasLevelTwoApplication = currentApplications.some((application) =>
    application.course_code === "level-02"
  );
  const courseSelect = document.getElementById("course-options");
  courseSelect.querySelector('option[value="level-01"]').disabled = hasLevelTwoApplication;
  if (hasLevelTwoApplication) courseSelect.value = "level-02";
  const selectedExisting = currentApplications.find((application) =>
    application.course_code === selectedCourse() &&
    ["pending", "rejected"].includes(application.status)
  );
  const hasOpenCourseApplication = currentApplications.some((application) =>
    application.course_code === selectedCourse() &&
    ["unpaid", "pending", "approved"].includes(application.status)
  );
  const applicationHeading = document.querySelector(".application-heading h3");
  const applicationIntro = document.querySelector(".application-heading .workspace-copy");
  currentApplicationId = selectedExisting?.id || null;
  currentApplicationBucket = selectedExisting?.payment_bucket || null;
  currentApplicationPaymentPath = selectedExisting?.payment_path || null;
  applicationForm.hidden = hasOpenCourseApplication;
  document.getElementById("registration-guidance").hidden = hasOpenCourseApplication;
  applicationHeading.textContent = hasOpenCourseApplication ? "Your application status." : "Apply for your place.";
  applicationIntro.textContent = hasOpenCourseApplication
    ? "Track your payment review, registration number, and course access here."
    : "Choose your course, enter your academy details, and securely submit your payment proof for review.";
  applicationForm.elements.proof.required =
    !currentApplicationPaymentPath || currentApplicationBucket !== LMS_BUCKET;
  applicationForm.elements.branch.value = selectedExisting?.branch || "";
  applicationForm.elements.student_id.value = selectedExisting?.student_id || "";
  applicationForm.elements.teacher_name.value = selectedExisting?.teacher_name || "";
  applicationForm.elements.national_id.value = selectedExisting?.national_id || "";
  applicationForm.elements.whatsapp.value = selectedExisting?.whatsapp || "";
  applicationForm.querySelector(".file-note").textContent = currentApplicationId
    ? currentApplicationBucket === LMS_BUCKET
      ? "Choose a JPG, PNG, WebP or PDF up to 5 MB to replace your proof, or leave empty to keep it."
      : "This older proof must be replaced with a new JPG, PNG, WebP or PDF up to 5 MB."
    : "JPG, PNG, WebP or PDF · Max 5 MB · Stored privately for staff review.";
  updateApplicationCourseFields();
}

function updateStudentTabs(tabName) {
  document.querySelectorAll("[data-student-tab]").forEach((tab) => {
    const active = tab.dataset.studentTab === tabName;
    tab.classList.toggle("is-active", active);
    tab.setAttribute("aria-selected", String(active));
  });
  document.getElementById("student-phone-signin").hidden = tabName !== "phone";
  document.getElementById("student-signin").hidden = tabName !== "signin";
  document.getElementById("student-signup").hidden = tabName !== "signup";
  document.getElementById("student-phone-confirm").hidden = true;
  pendingPhoneConfirmation = null;
  setStatus("student-auth-status", "");
}

function updateStudentDashboardSummary() {
  const visibleApplications = getStudentVisibleApplications();
  const application = visibleApplications.find((item) => item.status === "approved") ||
    visibleApplications.find((item) => item.status === "unpaid") ||
    visibleApplications.find((item) => item.status === "pending") ||
    visibleApplications[0];
  const courseCode = application?.course_code;
  const statusLabels = {
    approved: "Access active",
    unpaid: "Unpaid",
    pending: "Payment under review",
    rejected: "Action needed",
  };

  document.querySelector("[data-dashboard-course]").textContent = courseCode
    ? courseCode === "level-02" ? "Level 02" : "Level 01"
    : "Choose a course";
  document.querySelector("[data-dashboard-course-note]").textContent = courseCode
    ? COURSE_NAMES[courseCode]
    : "Your enrolled academy programme";
  document.querySelector("[data-dashboard-status]").textContent = application
    ? statusLabels[application.status] || "Application received"
    : "Not enrolled";
  document.querySelector("[data-dashboard-mode]").textContent = courseCode === "level-02"
    ? "Online classes"
    : courseCode === "level-01" ? "Branch classes" : "Course based";
}

function showSignedOut() {
  currentUser = null;
  currentProfile = null;
  currentApplicationId = null;
  currentApplicationBucket = null;
  currentApplicationPaymentPath = null;
  currentApplications = [];
  currentMonthlyPayments = [];
  pendingPhoneConfirmation = null;
  document.getElementById("student-signup").reset();
  document.getElementById("student-phone-confirm").reset();
  document.getElementById("student-phone-confirm").hidden = true;
  updateStudentTabs("phone");
  document.getElementById("application-form").reset();
  document.getElementById("profile-form").reset();
  document.getElementById("account-deletion-history").innerHTML = "";
  document.getElementById("account-deletion-status").textContent = "";
  document.getElementById("request-account-deletion").disabled = false;
  document.getElementById("request-account-deletion").textContent = "Request account deletion";
  document.querySelector(".auth-grid").hidden = false;
  document.getElementById("student-workspace").hidden = true;
}

function showStudentWorkspace() {
  document.querySelector(".auth-grid").hidden = true;
  document.getElementById("student-workspace").hidden = false;
  const studentName = currentProfile.full_name || currentUser.phone || currentUser.email || "student";
  document.querySelector("[data-student-name]").textContent =
    studentName;
  document.querySelector("[data-student-email]").textContent = currentUser.phone || currentUser.email || "";
  updateStudentDashboardSummary();
}

function dateLabel(value, includeTime = true) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const options = { dateStyle: "medium" };
  if (includeTime) options.timeStyle = "short";
  return new Intl.DateTimeFormat(window.portalI18n ? window.portalI18n.getIntlLocale() : "en", options).format(date);
}

function statusClass(status) {
  if (status === "approved") return " is-approved";
  if (status === "rejected" || status === "declined") return " is-rejected";
  if (status === "unpaid") return " is-unpaid";
  return "";
}

async function loadAccountDeletionRequests() {
  const { data: requests, error } = await supabaseClient
    .from("account_deletion_requests")
    .select("id, status, reviewer_note, reviewed_at, created_at")
    .order("created_at", { ascending: false });
  if (error?.code === "PGRST205") {
    document.getElementById("request-account-deletion").disabled = true;
    document.getElementById("account-deletion-status").textContent =
      "Account deletion requests are unavailable. Apply the latest schema.sql in Supabase SQL Editor to enable them.";
    return;
  }
  if (error) throw error;

  const pendingRequest = requests.find((request) => request.status === "pending");
  const button = document.getElementById("request-account-deletion");
  button.disabled = Boolean(pendingRequest);
  button.textContent = pendingRequest ? "Deletion request pending" : "Request account deletion";
  document.getElementById("account-deletion-history").innerHTML = requests.length
    ? requests.map((request) => `
      <article class="application-row">
        <strong>Request submitted ${escapeHTML(dateLabel(request.created_at))}</strong>
        <span class="application-status${statusClass(request.status)}">${escapeHTML(request.status)}</span>
        ${request.reviewer_note ? `<p>Staff note: ${escapeHTML(request.reviewer_note)}</p>` : ""}
        ${request.reviewed_at ? `<p>Reviewed ${escapeHTML(dateLabel(request.reviewed_at))}</p>` : ""}
      </article>
    `).join("")
    : '<p class="resource-empty">You have not submitted an account deletion request.</p>';
}

async function submitAccountDeletionRequest() {
  const button = document.getElementById("request-account-deletion");
  const status = document.getElementById("account-deletion-status");
  if (!currentUser || currentProfile?.role !== "student") {
    status.textContent = "Sign in with your student account before requesting deletion.";
    return;
  }
  if (!window.confirm("Send an account deletion request to academy staff? Your account will not be deleted immediately. If staff processes the request, your profile and LMS records will be removed.")) {
    return;
  }
  button.disabled = true;
  button.textContent = "Sending request…";
  status.textContent = "";
  try {
    const { error } = await supabaseClient.rpc("submit_own_account_deletion_request");
    if (error) throw error;
    status.textContent = "Your request was sent to academy staff. You can continue using your account until they process it.";
    await loadAccountDeletionRequests();
  } catch (error) {
    status.textContent = error.message || "Could not send your account deletion request.";
    button.disabled = false;
    button.textContent = "Request account deletion";
  }
}

async function loadStudentApplications() {
  const list = document.getElementById("student-applications");
  const { data: applications, error } = await supabaseClient
    .from("course_enrollments")
    .select("id, course_code, branch, whatsapp, student_id, teacher_name, national_id, payment_bucket, payment_path, status, reviewer_note, completed_at, created_at")
    .eq("user_id", currentUser.id)
    .order("created_at", { ascending: false });
  if (error) throw error;
  currentApplications = applications || [];
  updateStudentDashboardSummary();
  const visibleApplications = getStudentVisibleApplications();

  const signedProofs = await Promise.all(visibleApplications.map(async (application) => {
    if (!application.payment_path) return { url: "", error: "" };
    try {
      return { url: await createSignedProofUrl(application.payment_bucket, application.payment_path), error: "" };
    } catch (error) {
      return { url: "", error: error.message || "Unable to create a private proof link." };
    }
  }));
  list.innerHTML = visibleApplications.length
    ? visibleApplications.map((application, index) => `
      <article class="application-row">
        <strong>${escapeHTML(COURSE_NAMES[application.course_code] || application.course_code)}${application.course_code === "level-01" ? ` · ${escapeHTML(application.branch)}` : ""}</strong>
        <p>Submitted ${escapeHTML(dateLabel(application.created_at))}</p>
        <span class="application-status${statusClass(application.status)}">${escapeHTML(application.status)}</span>
        ${application.course_code === "level-01" ? `<p>Registration number: ${escapeHTML(application.student_id || (
          application.status === "approved" ? "Pending staff assignment" : application.status === "pending" ? "Issued after payment approval" : "Contact academy staff"
        ))}</p>` : ""}
        <p>National ID / Passport: ${escapeHTML(application.national_id || "Not recorded")} · WhatsApp: ${escapeHTML(application.whatsapp)}</p>
        ${application.course_code === "level-01" && application.teacher_name ? `<p>Level 01 teacher: ${escapeHTML(application.teacher_name)}</p>` : ""}
        ${application.course_code === "level-01" && application.completed_at ? "<p>Level 01 completion confirmed by academy staff.</p>" : ""}
        ${application.status === "unpaid"
          ? "<p>Payment status: Unpaid · Waiting for staff approval before classroom access.</p>"
          : signedProofs[index].url
          ? `<p><a class="review-proof" href="${escapeHTML(signedProofs[index].url)}" target="_blank" rel="noopener noreferrer">View your private payment proof ↗</a></p>`
          : `<p>${escapeHTML(signedProofs[index].error)}</p>`}
        ${application.reviewer_note ? `<p>Staff note: ${escapeHTML(application.reviewer_note)}</p>` : ""}
      </article>
    `).join("")
    : "";

  syncApplicationForm();
  setStatus("application-status", visibleApplications.some((application) => application.status === "unpaid")
    ? "Your Level 02 registration is Unpaid. Staff approval is required to unlock the classroom."
    : visibleApplications.some((application) => application.status === "pending")
    ? "Your application is with academy staff for payment review."
    : visibleApplications.some((application) => application.status === "approved")
      ? "Your approved courses and monthly payment records are shown below."
      : visibleApplications.some((application) => application.status === "rejected")
        ? "A previous payment was not approved. Read the staff note, then update the relevant application."
        : "");
  await loadStudentMonthlyPayments();
  await loadStudentMaterials();
}

async function loadStudentMaterials() {
  const container = document.getElementById("student-classrooms");
  const approvedCourses = [...new Set(getStudentVisibleApplications()
    .filter((application) => application.status === "approved")
    .map((application) => application.course_code))];
  if (!approvedCourses.length) {
    container.innerHTML = '<p class="resource-empty">Approved live class links and monthly learning materials will appear here.</p>';
    setStatus("resource-status", "");
    return;
  }
  const { data: materials, error } = await supabaseClient
    .from("course_materials")
    .select("id, course_code, kind, title, url, description, starts_at, month_key, notes_path, created_at")
    .in("course_code", approvedCourses)
    .order("starts_at", { ascending: true, nullsFirst: false })
    .order("created_at", { ascending: false });
  if (error) throw error;
  const onlineMaterials = materials.filter((material) => material.course_code === "level-02");
  const liveClasses = onlineMaterials.filter((material) => material.kind === "live_class");
  const recordings = await Promise.all(onlineMaterials
    .filter((material) => material.kind === "recording")
    .map(async (material) => {
      if (!material.notes_path) return { ...material, notesUrl: "", notesError: "" };
      const { data, error: signedUrlError } = await supabaseClient.storage
        .from(COURSE_NOTES_BUCKET)
        .createSignedUrl(material.notes_path, 300);
      if (signedUrlError) return { ...material, notesUrl: "", notesError: signedUrlError.message };
      return { ...material, notesUrl: data.signedUrl, notesError: "" };
    }));
  const courseCards = approvedCourses.map((courseCode) => {
    const courseLiveClasses = liveClasses.filter((material) => material.course_code === courseCode);
    const courseRecordings = recordings.filter((material) => material.course_code === courseCode);
    const liveMarkup = courseLiveClasses.length
      ? courseLiveClasses.map((material) => `
        <article class="resource-card resource-card-live">
          <div class="resource-card-meta"><span class="resource-type">LIVE CLASS</span>${material.starts_at ? `<time datetime="${escapeHTML(material.starts_at)}">${escapeHTML(dateLabel(material.starts_at))}</time>` : ""}</div>
          <h5>${escapeHTML(material.title)}</h5>
          ${material.description ? `<p>${escapeHTML(material.description)}</p>` : ""}
          <div class="resource-actions"><a class="resource-action resource-action-primary" href="${escapeHTML(material.url)}" target="_blank" rel="noopener noreferrer">Join live class <span aria-hidden="true">↗</span></a></div>
        </article>`).join("")
      : '<p class="resource-empty">Live class links appear here when the academy adds them.</p>';
    const liveGroupMarkup = courseCode === "level-01"
      ? `<div class="resource-group"><h5>Class format</h5><p class="resource-empty">Physical classes only at your selected branch. Online classes and recordings are not available for Level 01.</p></div>`
      : `<section class="resource-group" id="level02-live-classes"><h5>Live classes</h5><div class="resource-list">${liveMarkup}</div></section>`;
    const recordingMarkup = courseRecordings.length
      ? courseRecordings.map((material) => `
        <article class="resource-card resource-card-recording">
          <div class="resource-card-meta"><span class="resource-type">MONTH ${escapeHTML(material.month_key || "—")}</span>${material.starts_at ? `<time datetime="${escapeHTML(material.starts_at)}">${escapeHTML(dateLabel(material.starts_at, false))}</time>` : ""}</div>
          <h5>${escapeHTML(material.title)}</h5>
          ${material.description ? `<p>${escapeHTML(material.description)}</p>` : ""}
          <div class="resource-actions">
            <a class="resource-action resource-action-primary" href="${escapeHTML(material.url)}" target="_blank" rel="noopener noreferrer">Watch Zoom recording <span aria-hidden="true">↗</span></a>
          </div>
        </article>`).join("")
      : '<p class="resource-empty">Zoom recordings appear here after staff approves your Level 02 registration as Paid.</p>';
    const recipeMarkup = courseRecordings.length
      ? courseRecordings.map((material) => `
        <article class="resource-card resource-card-recipe">
          <div class="resource-card-meta"><span class="resource-type">MONTH ${escapeHTML(material.month_key || "—")}</span></div>
          <h5>${escapeHTML(material.title)}</h5>
          ${material.description ? `<p>${escapeHTML(material.description)}</p>` : ""}
          <div class="resource-actions">
            ${material.notesUrl
              ? `<a class="resource-action resource-action-secondary" href="${escapeHTML(material.notesUrl)}" target="_blank" rel="noopener noreferrer">Open recipe PDF <span aria-hidden="true">↗</span></a>`
              : material.notesError
                ? `<p class="resource-unavailable" role="status">Recipe PDF could not be opened: ${escapeHTML(material.notesError)}</p>`
                : '<p class="resource-unavailable">Recipe PDF has not been added yet.</p>'}
          </div>
        </article>`).join("")
      : '<p class="resource-empty">Recipes appear here after staff approves your Level 02 registration as Paid.</p>';
    const recordingsAndRecipesMarkup = courseCode === "level-02"
      ? `<section class="resource-group" id="level02-zoom-recordings"><h5>Zoom recordings</h5><div class="resource-list">${recordingMarkup}</div></section>
         <section class="resource-group" id="level02-recipes"><h5>Recipes</h5><div class="resource-list">${recipeMarkup}</div></section>`
      : "";
    return `<section class="course-classroom"><header class="course-classroom-heading"><div><span class="classroom-course-kicker">APPROVED COURSE</span><h4>${escapeHTML(COURSE_NAMES[courseCode] || courseCode)}</h4></div><span class="classroom-access-status">ACCESS ACTIVE</span></header>${liveGroupMarkup}${recordingsAndRecipesMarkup}</section>`;
  });
  container.innerHTML = courseCards.join("");
  setStatus("resource-status", "");
}

async function loadStudentMonthlyPayments() {
  const panel = document.getElementById("monthly-payment-panel");
  const container = document.getElementById("student-monthly-payments");
  const approvedEnrollments = getStudentVisibleApplications()
    .filter((application) => application.status === "approved");
  panel.hidden = approvedEnrollments.length === 0;
  if (!approvedEnrollments.length) {
    container.innerHTML = "";
    currentMonthlyPayments = [];
    return;
  }
  const { data: payments, error } = await supabaseClient
    .from("course_monthly_payments")
    .select("id, enrollment_id, month_key, payment_path, status, reviewer_note, reviewed_at, created_at")
    .order("created_at", { ascending: false });
  if (error) throw error;
  const visibleEnrollmentIds = new Set(approvedEnrollments.map((enrollment) => enrollment.id));
  currentMonthlyPayments = (payments || []).filter((payment) =>
    visibleEnrollmentIds.has(payment.enrollment_id)
  );
  const paymentProofs = await Promise.all(currentMonthlyPayments.map(async (payment) => {
    try {
      return await createSignedProofUrl(LMS_BUCKET, payment.payment_path);
    } catch (proofError) {
      return { error: proofError.message || "The private payment slip could not be opened." };
    }
  }));
  container.innerHTML = `${approvedEnrollments.map((enrollment) => {
    const history = currentMonthlyPayments.filter((payment) => payment.enrollment_id === enrollment.id);
    return `
      <article class="monthly-course">
        <h4>${escapeHTML(COURSE_NAMES[enrollment.course_code] || enrollment.course_code)}</h4>
        <form class="lms-form monthly-payment-form" data-enrollment-id="${escapeHTML(enrollment.id)}">
          <label>Payment month<input name="month_key" type="month" required></label>
          <label>Payment slip<input name="proof" type="file" accept="image/jpeg,image/png,image/webp,application/pdf,.pdf" required><span class="file-note">JPG, PNG, WebP or PDF · Max 5 MB.</span></label>
          <button class="button button-red" type="submit">Submit monthly payment</button>
          <p class="lms-status" aria-live="polite"></p>
        </form>
        <div class="monthly-payment-history">${history.length ? history.map((payment) => {
          const index = currentMonthlyPayments.indexOf(payment);
          const proof = paymentProofs[index];
          return `<article class="application-row">
            <strong>${escapeHTML(payment.month_key)}</strong>
            <span class="application-status${statusClass(payment.status)}">${escapeHTML(payment.status)}</span>
            ${proof && typeof proof === "string"
              ? `<p><a class="review-proof" href="${escapeHTML(proof)}" target="_blank" rel="noopener noreferrer">View submitted payment slip ↗</a></p>`
              : `<p>${escapeHTML(proof?.error || "Payment slip unavailable.")}</p>`}
            ${payment.reviewer_note ? `<p>Staff note: ${escapeHTML(payment.reviewer_note)}</p>` : ""}
          </article>`;
        }).join("") : '<p class="resource-empty">No monthly payments submitted yet.</p>'}</div>
      </article>`;
  }).join("")}`;
  container.querySelectorAll(".monthly-payment-form").forEach((form) => {
    form.addEventListener("submit", handleMonthlyPayment);
  });
}

async function handleMonthlyPayment(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const status = form.querySelector(".lms-status");
  status.textContent = "";
  setBusy(form, true, "Submitting securely…");
  let uploadedPath = null;
  let paymentSaved = false;
  try {
    if (!currentUser || currentProfile?.role !== "student") {
      throw new Error("Sign in with your student account before submitting a monthly payment.");
    }
    const enrollment = currentApplications.find((application) =>
      application.id === form.dataset.enrollmentId && application.status === "approved"
    );
    if (!enrollment) throw new Error("The course is not approved for monthly payment submission.");
    const values = new FormData(form);
    const monthKey = String(values.get("month_key") || "");
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(monthKey)) throw new Error("Choose a valid payment month.");
    const existing = currentMonthlyPayments.find((payment) =>
      payment.enrollment_id === enrollment.id && payment.month_key === monthKey
    );
    if (existing && existing.status !== "rejected") {
      throw new Error(`Payment for ${monthKey} is already ${existing.status}.`);
    }
    const proof = values.get("proof");
    const proofType = proof instanceof File ? proofMimeType(proof) : "";
    if (!(proof instanceof File) || proof.size === 0) throw new Error("Choose your monthly payment slip.");
    if (!allowedProofTypes.includes(proofType)) throw new Error("Upload a JPG, PNG, WebP or PDF payment slip.");
    if (proof.size > MAX_PROOF_SIZE) throw new Error("The payment slip must be 5 MB or smaller.");
    const extension = proofType === "image/png" ? "png"
      : proofType === "image/webp" ? "webp"
        : proofType === "application/pdf" ? "pdf" : "jpg";
    uploadedPath = `${currentUser.id}/${crypto.randomUUID()}.${extension}`;
    const { error: uploadError } = await supabaseClient.storage
      .from(LMS_BUCKET)
      .upload(uploadedPath, proof, { contentType: proofType, upsert: false });
    if (uploadError) throw uploadError;
    const { error } = await supabaseClient.rpc("submit_course_month_payment", {
      p_enrollment_id: enrollment.id,
      p_month_key: monthKey,
      p_payment_path: uploadedPath,
    });
    if (error) throw error;
    paymentSaved = true;
    if (existing?.payment_path) {
      const { error: cleanupError } = await supabaseClient.storage.from(LMS_BUCKET).remove([existing.payment_path]);
      if (cleanupError) {
        status.textContent = `Payment submitted, but the replaced rejected slip could not be removed: ${cleanupError.message}`;
      }
    }
    uploadedPath = null;
    form.reset();
    if (!status.textContent) status.textContent = "Monthly payment slip submitted for staff review.";
    await loadStudentMonthlyPayments();
    await loadStudentMaterials();
  } catch (error) {
    let message = error.message || "Could not submit the monthly payment.";
    if (uploadedPath) {
      const { error: cleanupError } = await supabaseClient.storage.from(LMS_BUCKET).remove([uploadedPath]);
      if (cleanupError) message += ` Temporary payment slip could not be removed: ${cleanupError.message}`;
    }
    status.textContent = paymentSaved
      ? `Monthly payment was submitted, but a follow-up action failed: ${message}`
      : message;
  } finally {
    setBusy(form, false);
  }
}

async function createSignedProofUrl(bucket, path) {
  const { data, error } = await supabaseClient.storage
    .from(bucket === LEGACY_LMS_BUCKET ? LEGACY_LMS_BUCKET : LMS_BUCKET)
    .createSignedUrl(path, 300);
  if (error) throw error;
  return data.signedUrl;
}

async function loadCurrentAccount(user) {
  if (!user || !supabaseClient) {
    showSignedOut();
    return;
  }
  currentUser = user;
  const { data: profile, error } = await supabaseClient
    .from("profiles")
    .select("id, full_name, role")
    .eq("id", user.id)
    .maybeSingle();
  if (error) throw error;
  if (!profile || !["student", "staff", "admin"].includes(profile.role)) {
    await supabaseClient.auth.signOut();
    showSignedOut();
    throw new Error("Your academy profile is missing or not authorised. Contact an academy administrator.");
  }
  currentProfile = profile;
  if (profile.role === "staff" || profile.role === "admin") {
    window.location.assign(new URL("staff/", window.location.href).toString());
    return;
  } else {
    document.getElementById("profile-form").elements.full_name.value = profile.full_name || "";
    showStudentWorkspace();
    await loadStudentApplications();
    await loadAccountDeletionRequests();
    const dashboardTarget = location.hash === "#student-application"
      ? document.getElementById("student-application")
      : document.getElementById("student-overview");
    dashboardTarget.scrollIntoView({ behavior: "smooth" });
  }
}

async function handleStudentSignIn(event) {
  event.preventDefault();
  const form = event.currentTarget;
  setStatus("student-auth-status", "");
  if (!requireConfigured()) return;
  setBusy(form, true, "Signing in…");
  try {
    const values = new FormData(form);
    const { data, error } = await supabaseClient.auth.signInWithPassword({
      email: values.get("email"),
      password: values.get("password"),
    });
    if (error) throw error;
    await loadCurrentAccount(data.user);
  } catch (error) {
    setStatus("student-auth-status", error.message || "Student login failed.");
  } finally {
    setBusy(form, false);
  }
}

async function handleStudentPhoneSignIn(event) {
  event.preventDefault();
  const form = event.currentTarget;
  setStatus("student-auth-status", "");
  if (!requireConfigured()) return;
  setBusy(form, true, "Opening your classroom…");
  try {
    const values = new FormData(form);
    const { data, error } = await supabaseClient.auth.signInWithPassword({
      phone: normalizeLoginPhone(values.get("phone")),
      password: values.get("password"),
    });
    if (error) throw error;
    await loadCurrentAccount(data.user);
  } catch (error) {
    setStatus("student-auth-status", error.message || "Phone login failed.");
  } finally {
    setBusy(form, false);
  }
}

async function handleStudentSignUp(event) {
  event.preventDefault();
  const form = event.currentTarget;
  setStatus("student-auth-status", "");
  if (!requireConfigured()) return;
  const values = new FormData(form);
  const fullName = String(values.get("full_name") || "").trim();
  const nationalId = String(values.get("national_id") || "").trim();
  let phone;
  try {
    phone = normalizeLoginPhone(values.get("phone"));
  } catch (error) {
    setStatus("student-auth-status", error.message);
    return;
  }
  if (!fullName || fullName.length > 120 || !nationalId || nationalId.length > 20) {
    setStatus("student-auth-status", "Enter your name and a valid National ID / Passport number.");
    return;
  }
  if (values.get("password") !== values.get("password_confirmation")) {
    setStatus("student-auth-status", "Your passwords do not match. Please check and try again.");
    return;
  }
  setBusy(form, true, "Creating account…");
  try {
    const { data, error } = await supabaseClient.auth.signUp({
      phone,
      password: values.get("password"),
      options: {
        data: {
          full_name: fullName,
          national_id: nationalId,
          whatsapp: phone,
          qc_registration: "level-02-phone",
        },
      },
    });
    if (error) throw error;
    form.reset();
    if (data.session && data.user) {
      await loadCurrentAccount(data.user);
    } else if (data.user) {
      pendingPhoneConfirmation = phone;
      document.getElementById("student-phone-confirm").hidden = false;
      form.hidden = true;
      setStatus("student-auth-status", "Your registration is saved as Unpaid. Enter the SMS code to verify your phone; staff approval is required for classroom access.");
    } else {
      throw new Error("The account was not created. Please check your phone number and try again.");
    }
  } catch (error) {
    setStatus("student-auth-status", error.message || "Could not create your account.");
  } finally {
    setBusy(form, false);
  }
}

async function handleStudentPhoneConfirmation(event) {
  event.preventDefault();
  const form = event.currentTarget;
  if (!pendingPhoneConfirmation) {
    setStatus("student-auth-status", "Register again to receive a phone verification code.");
    return;
  }
  const token = String(new FormData(form).get("token") || "").trim();
  setStatus("student-auth-status", "");
  setBusy(form, true, "Verifying phone…");
  try {
    const { data, error } = await supabaseClient.auth.verifyOtp({
      phone: pendingPhoneConfirmation,
      token,
      type: "sms",
    });
    if (error) throw error;
    if (!data.user) throw new Error("Phone verification did not return a signed-in account.");
    pendingPhoneConfirmation = null;
    form.reset();
    form.hidden = true;
    await loadCurrentAccount(data.user);
  } catch (error) {
    setStatus("student-auth-status", error.message || "Could not verify your phone.");
  } finally {
    setBusy(form, false);
  }
}

async function resendStudentPhoneCode() {
  if (!pendingPhoneConfirmation) {
    setStatus("student-auth-status", "Register again to receive a phone verification code.");
    return;
  }
  const button = document.getElementById("resend-phone-code");
  button.disabled = true;
  try {
    const { error } = await supabaseClient.auth.resend({
      type: "sms",
      phone: pendingPhoneConfirmation,
    });
    if (error) throw error;
    setStatus("student-auth-status", "A new verification code was sent.");
  } catch (error) {
    setStatus("student-auth-status", error.message || "Could not resend the verification code.");
  } finally {
    button.disabled = false;
  }
}

async function handleStaffSignIn(event) {
  event.preventDefault();
  const form = event.currentTarget;
  setStatus("staff-auth-status", "");
  if (!requireConfigured()) return;
  setBusy(form, true, "Checking staff account…");
  try {
    const values = new FormData(form);
    const { data, error } = await supabaseClient.auth.signInWithPassword({
      email: values.get("email"),
      password: values.get("password"),
    });
    if (error) throw error;
    const { data: profile, error: profileError } = await supabaseClient
      .from("profiles")
      .select("id, full_name, role")
      .eq("id", data.user.id)
      .maybeSingle();
    if (profileError) throw profileError;
    if (!profile || !["staff", "admin"].includes(profile.role)) {
      await supabaseClient.auth.signOut();
      showSignedOut();
      throw new Error("This account does not have staff access. Please use an invite-only academy staff account.");
    }
    await loadCurrentAccount(data.user);
  } catch (error) {
    setStatus("staff-auth-status", error.message || "Staff login failed.");
  } finally {
    setBusy(form, false);
  }
}

async function handleInvitePassword(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const values = new FormData(form);
  const password = String(values.get("password") || "");
  const confirmation = String(values.get("password_confirmation") || "");
  setStatus("invite-password-status", "");
  if (password !== confirmation) {
    setStatus("invite-password-status", "The passwords do not match.");
    return;
  }
  if (!requireConfigured()) return;

  setBusy(form, true, "Saving password…");
  try {
    const session = await resolveCallbackSession();
    if (!session) throw new Error("No active Supabase session was received. Check the callback details below and request a new link if needed.");
    const { data: profile, error: profileError } = await supabaseClient
      .from("profiles")
      .select("id, role")
      .eq("id", session.user.id)
      .maybeSingle();
    if (profileError) throw profileError;
    if (!profile || !["student", "staff", "admin"].includes(profile.role)) {
      throw new Error("Your academy account record is missing or invalid. Contact the academy administrator.");
    }
    const { data, error } = await supabaseClient.auth.updateUser({ password });
    if (error) throw error;
    if (passwordSetupCallback === "invite" && !["staff", "admin"].includes(profile.role)) {
      const { error: signOutError } = await supabaseClient.auth.signOut();
      if (signOutError) throw signOutError;
      form.reset();
      setStatus(
        "invite-password-status",
        "Password saved, but staff access has not been granted. A trusted administrator must set this invited account's public.profiles.role to 'staff'. After that, sign in with this email and the password you just created."
      );
      return;
    }
    setStatus("invite-password-status", "Password saved. Opening your academy account…");
    form.reset();
    await loadCurrentAccount(data.user);
  } catch (error) {
    setStatus("invite-password-status", error.message || "Could not set your password.");
  } finally {
    setBusy(form, false);
  }
}

async function handleApplication(event) {
  event.preventDefault();
  const form = event.currentTarget;
  setStatus("application-status", "");
  setBusy(form, true, "Submitting securely…");
  let uploadedPath = null;
  let applicationSaved = false;
  try {
    if (!currentUser || currentProfile?.role !== "student") {
      throw new Error("Please sign in with your student account before applying.");
    }
    const values = new FormData(form);
    const courseCode = String(values.get("course_code") || "");
    if (!Object.hasOwn(COURSE_NAMES, courseCode)) throw new Error("Choose a valid course.");
    const proof = values.get("proof");
    const hasNewProof = proof instanceof File && proof.size > 0;
    const proofType = hasNewProof ? proofMimeType(proof) : "";
    if (hasNewProof && !allowedProofTypes.includes(proofType)) {
      throw new Error("Upload a JPG, PNG, WebP or PDF payment proof.");
    }
    if (hasNewProof && proof.size > MAX_PROOF_SIZE) {
      throw new Error("The payment proof must be 5 MB or smaller.");
    }
    if (!hasNewProof && (!currentApplicationPaymentPath || currentApplicationBucket !== LMS_BUCKET)) {
      throw new Error("Upload a payment proof before submitting your application.");
    }
    const branches = window.QC_ACADEMY_BRANCHES || [];
    const branch = values.get("branch");
    if (!branches.includes(branch)) throw new Error("Choose a valid academy branch.");
    const studentId = String(values.get("student_id") || "").trim();
    if (courseCode === "level-02" && (!studentId || studentId.length > 80)) {
      throw new Error("Enter the Level 01 registration number issued by academy staff.");
    }
    const teacherName = String(values.get("teacher_name") || "").trim();
    const nationalId = String(values.get("national_id") || "").trim();
    if (!nationalId || nationalId.length > 20) {
      throw new Error("Enter a valid National ID / Passport number.");
    }
    if (courseCode === "level-02" && (!teacherName || teacherName.length > 120)) {
      throw new Error("Enter the Level 01 teacher's name.");
    }
    const whatsapp = String(values.get("whatsapp")).trim();
    if (whatsapp.replace(/\D/g, "").length < 9) throw new Error("Enter a valid WhatsApp number.");
    const currentCourseApplication = currentApplications.find((application) =>
      application.course_code === courseCode &&
      ["pending", "rejected"].includes(application.status)
    );
    if ((currentCourseApplication?.id || null) !== currentApplicationId) {
      throw new Error("The selected course application changed. Refresh the page and try again.");
    }
    let paymentPath = currentApplicationPaymentPath;
    let paymentBucket = currentApplicationBucket;
    if (hasNewProof) {
      const extension = proofType === "image/png" ? "png"
        : proofType === "image/webp" ? "webp"
          : proofType === "application/pdf" ? "pdf" : "jpg";
      uploadedPath = `${currentUser.id}/${crypto.randomUUID()}.${extension}`;
      const { error: uploadError } = await supabaseClient.storage
        .from(LMS_BUCKET)
        .upload(uploadedPath, proof, { contentType: proofType, upsert: false });
      if (uploadError) throw uploadError;
      paymentPath = uploadedPath;
      paymentBucket = LMS_BUCKET;
    }

    if (currentApplicationId) {
      const { error: updateError } = await supabaseClient.rpc("update_own_course_application", {
        p_enrollment_id: currentApplicationId,
        p_course_code: courseCode,
        p_branch: branch,
        p_student_id: courseCode === "level-02" ? studentId : null,
        p_teacher_name: courseCode === "level-02" ? teacherName : null,
        p_national_id: nationalId,
        p_whatsapp: whatsapp,
        p_payment_path: paymentPath,
      });
      if (updateError) throw updateError;
    } else {
      const { error: applicationError } = await supabaseClient
        .from("course_enrollments")
        .insert({
          user_id: currentUser.id,
          course_code: courseCode,
          branch,
          student_id: courseCode === "level-02" ? studentId : null,
          teacher_name: courseCode === "level-02" ? teacherName : null,
          national_id: nationalId,
          whatsapp,
          payment_bucket: paymentBucket,
          payment_path: paymentPath,
          status: "pending",
        });
      if (applicationError) throw applicationError;
    }
    applicationSaved = true;
    const previousBucket = currentApplicationBucket;
    const previousPath = currentApplicationPaymentPath;
    uploadedPath = null;
    form.reset();
    form.elements.course_code.value = courseCode;
    currentApplicationId = null;
    currentApplicationBucket = null;
    currentApplicationPaymentPath = null;
    let cleanupNotice = "";
    if (previousPath && previousPath !== paymentPath) {
      const { error: cleanupError } = await supabaseClient.storage.from(previousBucket).remove([previousPath]);
      if (cleanupError) {
        cleanupNotice = `Application updated, but the replaced proof could not be removed: ${cleanupError.message}`;
      }
    }
    if (!cleanupNotice) {
      setStatus("application-status", "Application submitted securely. Course access starts after academy staff reviews your payment proof.");
    }
    await loadStudentApplications();
    if (cleanupNotice) setStatus("application-status", cleanupNotice);
  } catch (error) {
    let message = error.message || "Could not submit the application.";
    if (uploadedPath) {
      const { error: cleanupError } = await supabaseClient.storage.from(LMS_BUCKET).remove([uploadedPath]);
      if (cleanupError) {
        message += ` The payment screenshot could not be removed from temporary storage: ${cleanupError.message}`;
      }
    }
    setStatus("application-status", applicationSaved
      ? `Application was submitted, but a follow-up action failed: ${message}`
      : message);
  } finally {
    setBusy(form, false);
    if (form.id === "application-form") {
      form.querySelector('button[type="submit"]').textContent = currentApplicationId
        ? "Update my application"
        : "Submit course application";
    }
  }
}

async function handleProfileUpdate(event) {
  event.preventDefault();
  const form = event.currentTarget;
  setStatus("profile-status", "");
  if (!currentUser || currentProfile?.role !== "student") {
    setStatus("profile-status", "Sign in with your student account before editing your profile.");
    return;
  }
  setBusy(form, true, "Saving profile…");
  try {
    const fullName = String(new FormData(form).get("full_name") || "").trim();
    if (!fullName || fullName.length > 120) throw new Error("Enter a name of 1–120 characters.");
    const { data, error } = await supabaseClient
      .from("profiles")
      .update({ full_name: fullName })
      .eq("id", currentUser.id)
      .select("id, full_name, role")
      .single();
    if (error) throw error;
    currentProfile = data;
    document.querySelector("[data-student-name]").textContent = data.full_name;
    updateStudentDashboardSummary();
    setStatus("profile-status", "Your profile name was updated.");
  } catch (error) {
    setStatus("profile-status", error.message || "Could not update your profile.");
  } finally {
    setBusy(form, false);
  }
}

function initPortalForms() {
  document.querySelectorAll("[data-student-tab]").forEach((tab) => {
    tab.addEventListener("click", () => updateStudentTabs(tab.dataset.studentTab));
  });
  document.querySelectorAll("[data-dashboard-nav]").forEach((link) => {
    link.addEventListener("click", () => {
      document.querySelectorAll("[data-dashboard-nav]").forEach((item) => {
        const active = item === link;
        item.classList.toggle("is-active", active);
        if (active) item.setAttribute("aria-current", "page");
        else item.removeAttribute("aria-current");
      });
    });
  });
  document.getElementById("student-phone-signin").addEventListener("submit", handleStudentPhoneSignIn);
  document.getElementById("student-signin").addEventListener("submit", handleStudentSignIn);
  document.getElementById("student-signup").addEventListener("submit", handleStudentSignUp);
  document.getElementById("student-phone-confirm").addEventListener("submit", handleStudentPhoneConfirmation);
  document.getElementById("resend-phone-code").addEventListener("click", resendStudentPhoneCode);
  document.getElementById("staff-signin").addEventListener("submit", handleStaffSignIn);
  document.getElementById("invite-password-form").addEventListener("submit", handleInvitePassword);
  document.getElementById("application-form").addEventListener("submit", handleApplication);
  document.getElementById("course-options").addEventListener("change", syncApplicationForm);
  document.getElementById("refresh-student-applications").addEventListener("click", async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    setStatus("application-status", "Refreshing your application status…");
    try {
      await loadStudentApplications();
    } catch (error) {
      setStatus("application-status", `Could not refresh your application status: ${error.message}`);
    } finally {
      button.disabled = false;
    }
  });
  document.getElementById("refresh-student-materials").addEventListener("click", async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    setStatus("resource-status", "Refreshing your classroom…");
    try {
      await loadStudentApplications();
    } catch (error) {
      setStatus("resource-status", `Could not refresh your classroom: ${error.message}`);
    } finally {
      button.disabled = false;
    }
  });
  document.getElementById("profile-form").addEventListener("submit", handleProfileUpdate);
  document.getElementById("request-account-deletion").addEventListener("click", submitAccountDeletionRequest);
  document.querySelectorAll("[data-sign-out]").forEach((button) => {
    button.addEventListener("click", async () => {
      if (!supabaseClient) return;
      button.disabled = true;
      try {
        const { error } = await supabaseClient.auth.signOut();
        if (error) throw error;
        showSignedOut();
        window.scrollTo({ top: document.getElementById("portal-options").offsetTop, behavior: "smooth" });
      } catch (error) {
        const portalError = document.getElementById("portal-error");
        portalError.hidden = false;
        portalError.textContent = `Could not sign out: ${error.message}`;
      } finally {
        button.disabled = false;
      }
    });
  });
}

async function initLms() {
  configureBranchOptions();
  initPortalTheme();
  if (passwordSetupCallback) {
    document.getElementById("invite-password-setup").hidden = false;
    document.querySelector(".auth-grid").hidden = true;
    document.querySelector("#invite-password-form button[type=submit]").disabled = true;
    setStatus("invite-password-status", "Checking the invitation or recovery session…");
    updateCallbackDiagnostic();
  }
  const requestedCourse = new URLSearchParams(window.location.search).get("course");
  if (Object.hasOwn(COURSE_NAMES, requestedCourse)) {
    document.getElementById("course-options").value = requestedCourse;
    updateApplicationCourseFields();
  }
  initPortalForms();
  document.getElementById("setup-notice").hidden = configured && Boolean(supabaseClient);
  if (!configured) return;
  if (!supabaseClient) {
    requireConfigured();
    return;
  }
  if (passwordSetupCallback) {
    supabaseClient.auth.onAuthStateChange((event, session) => {
      callbackAuthEvent = event;
      if (session) {
        if (hasCallbackPayload && event === "INITIAL_SESSION") {
          callbackCachedSessionIgnored = true;
        } else {
          callbackSession = session;
          if (callbackSessionResolver) callbackSessionResolver(session);
          clearAuthCallbackHash();
          setStatus("invite-password-status", "Secure account session received. Create a password to continue.");
        }
      }
      updateCallbackDiagnostic();
    });
  }
  try {
    if (passwordSetupCallback) {
      const session = await resolveCallbackSession();
      if (!session) {
        setStatus("invite-password-status", "No authenticated session was created from this link. If the callback is using file://, open the portal on an allowed HTTP(S) address. Otherwise, request a fresh invitation or recovery link.");
      } else {
        clearAuthCallbackHash();
        setStatus("invite-password-status", "Secure account session received. Create a password to continue.");
      }
      updateCallbackDiagnostic();
      return;
    }
    const { data, error } = await supabaseClient.auth.getSession();
    if (error) throw error;
    if (data.session) await loadCurrentAccount(data.session.user);
  } catch (error) {
    if (passwordSetupCallback) {
      updateCallbackDiagnostic(error.message || "Unknown callback error");
      setStatus("invite-password-status", "Supabase could not establish this account session. Review the callback details below; the token values are intentionally hidden.");
      return;
    }
    document.getElementById("portal-error").hidden = false;
    document.getElementById("portal-error").textContent =
      `The portal could not load your account. ${error.message || "Please reload and try again."}`;
  }
}

initLms();
