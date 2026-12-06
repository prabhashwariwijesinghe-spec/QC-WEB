const PAYMENT_BUCKETS = new Set(["payment-slips", "payment-proofs"]);
const NOTES_BUCKET = "course-notes";
const COURSE_NAMES = {
  "level-01": "Basic Cake Diploma — Level 1",
  "level-02": "Advanced Certificate in Cake Artistry & Decoration — Level 2",
};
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

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

function showAlert(message) {
  const alert = document.getElementById("staff-alert");
  alert.textContent = message;
  alert.hidden = false;
}

function clearAlert() {
  const alert = document.getElementById("staff-alert");
  alert.textContent = "";
  alert.hidden = true;
}

function dateLabel(value, includeTime = true) {
  if (!value) return "Not recorded";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not recorded";
  const options = { dateStyle: "medium" };
  if (includeTime) options.timeStyle = "short";
  return new Intl.DateTimeFormat(window.portalI18n ? window.portalI18n.getIntlLocale() : "en", options).format(date);
}

function statusClass(status) {
  if (status === "approved") return " is-approved";
  if (status === "rejected") return " is-rejected";
  return "";
}

function sriLankaWhatsAppUrl(number) {
  let phone = String(number || "").trim().replace(/[\s()-]/g, "");
  if (phone.startsWith("00")) phone = `+${phone.slice(2)}`;
  if (/^0\d{9}$/.test(phone)) phone = `+94${phone.slice(1)}`;
  else if (/^94\d{9}$/.test(phone)) phone = `+${phone}`;
  const international = phone.replace(/\D/g, "");
  if (!/^\+[1-9]\d{7,14}$/.test(phone)) return null;
  return `https://wa.me/${international}`;
}

function setGateMessage(message) {
  document.getElementById("staff-gate-message").textContent = message;
}

async function createSignedProofUrl(bucket, path) {
  if (!PAYMENT_BUCKETS.has(bucket) || !path) {
    throw new Error("The payment file has an invalid storage reference.");
  }
  const { data, error } = await supabaseClient.storage.from(bucket).createSignedUrl(path, 300);
  if (error) throw error;
  return data.signedUrl;
}

async function loadApplications() {
  const container = document.getElementById("staff-applications");
  const count = document.getElementById("application-count");
  count.textContent = "Loading registrations…";
  const { data: applications, error } = await supabaseClient
    .from("course_enrollments")
    .select("id, user_id, course_code, branch, whatsapp, student_id, teacher_name, national_id, payment_bucket, payment_path, status, reviewer_note, reviewed_by, reviewed_at, completed_at, created_at")
    .order("created_at", { ascending: false });
  if (error) throw error;

  if (!applications.length) {
    count.textContent = "No student registrations yet.";
    container.innerHTML = '<p class="resource-empty">Student applications and unpaid Level 02 registrations will appear here.</p>';
    return;
  }

  const profileIds = [...new Set(applications.flatMap((application) =>
    [application.user_id, application.reviewed_by].filter(Boolean)
  ))];
  const { data: profiles, error: profileError } = profileIds.length
    ? await supabaseClient.from("profiles").select("id, full_name").in("id", profileIds)
    : { data: [], error: null };
  if (profileError) throw profileError;
  const namesById = new Map((profiles || []).map((profile) => [profile.id, profile.full_name]));
  const proofResults = await Promise.all(applications.map(async (application) => {
    if (!application.payment_path) return { url: "", error: "" };
    try {
      return { url: await createSignedProofUrl(application.payment_bucket, application.payment_path), error: "" };
    } catch (error) {
      return { url: "", error: error.message || "The private file could not be opened." };
    }
  }));
  const pendingCount = applications.filter((application) =>
    ["unpaid", "pending"].includes(application.status)
  ).length;
  count.textContent = `${applications.length} registration${applications.length === 1 ? "" : "s"} · ${pendingCount} pending review · ${applications.filter((application) => application.course_code === "level-01" && application.status === "approved" && !application.completed_at).length} Level 01 completion${applications.filter((application) => application.course_code === "level-01" && application.status === "approved" && !application.completed_at).length === 1 ? "" : "s"} to confirm`;

  container.innerHTML = applications.map((application, index) => {
    const proofResult = proofResults[index];
    const whatsappUrl = sriLankaWhatsAppUrl(application.whatsapp);
    const reviewerName = namesById.get(application.reviewed_by);
    const reviewer = reviewerName
      ? `${escapeHTML(reviewerName)} (${escapeHTML(application.reviewed_by)})`
      : escapeHTML(application.reviewed_by || "Not reviewed");
    const reviewActions = ["unpaid", "pending"].includes(application.status)
      ? `<label class="review-note-label">Optional note for student<input class="review-note-input" type="text" maxlength="500" placeholder="Add a short note"></label>
         <div class="review-actions">
           <button type="button" data-review-status="approved">${application.status === "unpaid" ? "Approve / Paid" : "Approve course access"}</button>
           <button type="button" data-review-status="rejected">${application.status === "unpaid" ? "Reject registration" : "Reject payment"}</button>
         </div>`
      : "";
    const completionAction = application.course_code === "level-01" &&
      application.status === "approved" &&
      !application.completed_at
      ? '<button type="button" class="mark-complete-button" data-mark-complete>Confirm Level 01 completion</button>'
      : application.completed_at
        ? `<p class="review-audit">Level 01 completion confirmed ${escapeHTML(dateLabel(application.completed_at))}</p>`
        : "";
    const registrationAction = application.course_code === "level-01" &&
      application.status === "approved" &&
      !application.student_id
      ? `<form class="registration-issue-form" data-registration-form>
           <label>Issue student registration number<input name="student_id" type="text" maxlength="80" required placeholder="e.g. QC-2026-001"></label>
           <button type="submit" class="mark-complete-button">Issue number to student</button>
           <p class="registration-issue-status" role="status" aria-live="polite"></p>
         </form>`
      : "";
    return `
      <article class="review-card" data-enrollment-id="${escapeHTML(application.id)}" data-course-code="${escapeHTML(application.course_code)}" data-registration-status="${escapeHTML(application.status)}">
        <header>
          <strong>${escapeHTML(namesById.get(application.user_id) || "Student")}</strong>
          <span class="application-status${statusClass(application.status)}">${escapeHTML(application.status)}</span>
        </header>
        <p>${escapeHTML(COURSE_NAMES[application.course_code] || application.course_code)} · ${escapeHTML(application.branch)}</p>
        <p>Registration number: ${escapeHTML(application.student_id || (application.course_code === "level-01" ? "Not issued" : "Not recorded"))}${application.teacher_name ? ` · Level 01 teacher: ${escapeHTML(application.teacher_name)}` : ""}${application.national_id ? ` · National ID / Passport: ${escapeHTML(application.national_id)}` : ""}</p>
        <p>WhatsApp: ${escapeHTML(application.whatsapp)} · Submitted ${escapeHTML(dateLabel(application.created_at))}</p>
        <p>Student account: ${escapeHTML(application.user_id)}</p>
        ${whatsappUrl ? `<a class="review-proof" href="${escapeHTML(whatsappUrl)}" target="_blank" rel="noopener noreferrer">Message student on WhatsApp ↗</a><br>` : ""}
        ${application.status === "unpaid"
          ? "<p>Payment status: Unpaid · Verify payment before approving.</p>"
          : proofResult.url
          ? `<a class="review-proof" href="${escapeHTML(proofResult.url)}" target="_blank" rel="noopener noreferrer">View private payment slip ↗</a>`
          : `<p role="status">Payment file unavailable: ${escapeHTML(proofResult.error)}</p>`}
        ${application.reviewer_note ? `<p>Review note: ${escapeHTML(application.reviewer_note)}</p>` : ""}
        ${application.reviewed_at
          ? `<p class="review-audit">Reviewed by ${reviewer} · ${escapeHTML(dateLabel(application.reviewed_at))}</p>`
          : '<p class="review-audit">Review not yet recorded.</p>'}
        ${reviewActions}
        ${completionAction}
        ${registrationAction}
      </article>
    `;
  }).join("");

  container.querySelectorAll("[data-review-status]").forEach((button) => {
    button.addEventListener("click", async () => {
      const card = button.closest("[data-enrollment-id]");
      await reviewApplication(card, button.dataset.reviewStatus, button);
    });
  });
  container.querySelectorAll("[data-mark-complete]").forEach((button) => {
    button.addEventListener("click", async () => markLevelOneComplete(button.closest("[data-enrollment-id]"), button));
  });
  container.querySelectorAll("[data-registration-form]").forEach((form) => {
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const card = form.closest("[data-enrollment-id]");
      const button = form.querySelector('button[type="submit"]');
      const studentId = String(new FormData(form).get("student_id") || "").trim();
      if (!studentId || studentId.length > 80) {
        form.querySelector(".registration-issue-status").textContent = "Enter a registration number of 1–80 characters.";
        return;
      }
      if (!window.confirm(`Issue registration number ${studentId} to this Level 01 student?`)) return;
      button.disabled = true;
      form.querySelector(".registration-issue-status").textContent = "Issuing registration number…";
      try {
        const { error } = await supabaseClient.rpc("assign_level_one_registration_number", {
          p_enrollment_id: card.dataset.enrollmentId,
          p_student_id: studentId,
        });
        if (error) throw error;
      } catch (error) {
        form.querySelector(".registration-issue-status").textContent =
          `Could not issue the registration number: ${error.message}`;
        button.disabled = false;
        return;
      }
      showAlert("Registration number issued. The student can see it in their portal after refreshing application status.");
      try {
        await loadApplications();
      } catch (error) {
        showAlert(`The registration number was issued, but the application list could not refresh: ${error.message}`);
      }
    });
  });
}

async function reviewApplication(card, status, button) {
  const courseName = COURSE_NAMES[card.dataset.courseCode] || "this course";
  const isUnpaidRegistration = card.dataset.registrationStatus === "unpaid";
  const message = status === "approved"
    ? isUnpaidRegistration
      ? `Mark this ${courseName} registration Paid and unlock its classes and learning materials?`
      : `Approve this payment and grant ${courseName} access?`
    : isUnpaidRegistration
      ? "Reject this student registration? The student will not receive course access."
      : "Reject this payment? The student will not receive course access.";
  if (!window.confirm(message)) return;
  clearAlert();
  button.disabled = true;
  try {
    const reviewerNote = card.querySelector(".review-note-input")?.value.trim() || null;
    const { error } = await supabaseClient.rpc("review_course_enrollment", {
      p_enrollment_id: card.dataset.enrollmentId,
      p_status: status,
      p_reviewer_note: reviewerNote,
    });
    if (error) throw error;
  } catch (error) {
    showAlert(isUnpaidRegistration
      ? `Unable to ${status === "approved" ? "mark this registration Paid" : "reject this registration"}: ${error.message}`
      : `Unable to ${status} this payment: ${error.message}`);
    button.disabled = false;
    return;
  }
  try {
    await Promise.all([loadApplications(), loadMonthlyPayments()]);
  } catch (error) {
    showAlert(`The course review was saved, but the dashboard could not refresh: ${error.message}`);
  }
}

async function markLevelOneComplete(card, button) {
  if (!window.confirm("Record that this student has completed Level 01? Staff will verify the Level 01 registration number separately on their Level 02 application.")) return;
  clearAlert();
  button.disabled = true;
  try {
    const { error } = await supabaseClient.rpc("mark_level_one_complete", {
      p_enrollment_id: card.dataset.enrollmentId,
    });
    if (error) throw error;
  } catch (error) {
    showAlert(`Unable to confirm Level 01 completion: ${error.message}`);
    button.disabled = false;
    return;
  }
  try {
    await loadApplications();
  } catch (error) {
    showAlert(`Level 01 completion was saved, but the application list could not refresh: ${error.message}`);
  }
}

async function loadMonthlyPayments() {
  const container = document.getElementById("staff-monthly-payments");
  const count = document.getElementById("monthly-payment-count");
  count.textContent = "Loading monthly payments…";
  const { data: payments, error } = await supabaseClient
    .from("course_monthly_payments")
    .select("id, enrollment_id, user_id, month_key, payment_path, status, reviewer_note, reviewed_by, reviewed_at, created_at")
    .order("created_at", { ascending: false });
  if (error) throw error;
  if (!payments.length) {
    count.textContent = "No monthly payments submitted yet.";
    container.innerHTML = '<p class="resource-empty">Student monthly payment slips will appear here for review.</p>';
    return;
  }
  const enrollmentIds = [...new Set(payments.map((payment) => payment.enrollment_id))];
  const { data: enrollments, error: enrollmentError } = await supabaseClient
    .from("course_enrollments")
    .select("id, course_code, branch, student_id")
    .in("id", enrollmentIds);
  if (enrollmentError) throw enrollmentError;
  const enrollmentById = new Map((enrollments || []).map((enrollment) => [enrollment.id, enrollment]));
  const profileIds = [...new Set(payments.flatMap((payment) => [payment.user_id, payment.reviewed_by].filter(Boolean)))];
  const { data: profiles, error: profileError } = profileIds.length
    ? await supabaseClient.from("profiles").select("id, full_name").in("id", profileIds)
    : { data: [], error: null };
  if (profileError) throw profileError;
  const namesById = new Map((profiles || []).map((profile) => [profile.id, profile.full_name]));
  const proofResults = await Promise.all(payments.map(async (payment) => {
    try {
      return { url: await createSignedProofUrl("payment-slips", payment.payment_path), error: "" };
    } catch (error) {
      return { url: "", error: error.message || "The private file could not be opened." };
    }
  }));
  const pendingCount = payments.filter((payment) => payment.status === "pending").length;
  count.textContent = `${payments.length} monthly payment${payments.length === 1 ? "" : "s"} · ${pendingCount} pending review`;
  container.innerHTML = payments.map((payment, index) => {
    const enrollment = enrollmentById.get(payment.enrollment_id);
    const proofResult = proofResults[index];
    const reviewerName = namesById.get(payment.reviewed_by);
    const reviewer = reviewerName
      ? `${escapeHTML(reviewerName)} (${escapeHTML(payment.reviewed_by)})`
      : escapeHTML(payment.reviewed_by || "Not reviewed");
    const actions = payment.status === "pending"
      ? `<label class="review-note-label">Optional note for student<input class="review-note-input" type="text" maxlength="500" placeholder="Add a short note"></label>
         <div class="review-actions">
           <button type="button" data-month-review-status="approved">Approve this month</button>
           <button type="button" data-month-review-status="rejected">Reject payment</button>
         </div>`
      : "";
    return `
      <article class="review-card" data-month-payment-id="${escapeHTML(payment.id)}">
        <header>
          <strong>${escapeHTML(namesById.get(payment.user_id) || "Student")}</strong>
          <span class="application-status${statusClass(payment.status)}">${escapeHTML(payment.status)}</span>
        </header>
        <p>${escapeHTML(COURSE_NAMES[enrollment?.course_code] || enrollment?.course_code || "Course")} · ${escapeHTML(payment.month_key)} · ${escapeHTML(enrollment?.branch || "Branch not recorded")}</p>
        <p>Registration number: ${escapeHTML(enrollment?.student_id || "Not recorded")} · Submitted ${escapeHTML(dateLabel(payment.created_at))}</p>
        <p>Student account: ${escapeHTML(payment.user_id)}</p>
        ${proofResult.url
          ? `<a class="review-proof" href="${escapeHTML(proofResult.url)}" target="_blank" rel="noopener noreferrer">View private monthly payment slip ↗</a>`
          : `<p role="status">Payment file unavailable: ${escapeHTML(proofResult.error)}</p>`}
        ${payment.reviewer_note ? `<p>Review note: ${escapeHTML(payment.reviewer_note)}</p>` : ""}
        ${payment.reviewed_at ? `<p class="review-audit">Reviewed by ${reviewer} · ${escapeHTML(dateLabel(payment.reviewed_at))}</p>` : ""}
        ${actions}
      </article>`;
  }).join("");
  container.querySelectorAll("[data-month-review-status]").forEach((button) => {
    button.addEventListener("click", async () => reviewMonthlyPayment(
      button.closest("[data-month-payment-id]"),
      button.dataset.monthReviewStatus,
      button
    ));
  });
}

async function reviewMonthlyPayment(card, status, button) {
  const message = status === "approved"
    ? "Approve this monthly payment record?"
    : "Reject this monthly payment record?";
  if (!window.confirm(message)) return;
  clearAlert();
  button.disabled = true;
  try {
    const { error } = await supabaseClient.rpc("review_course_month_payment", {
      p_payment_id: card.dataset.monthPaymentId,
      p_status: status,
      p_reviewer_note: card.querySelector(".review-note-input")?.value.trim() || null,
    });
    if (error) throw error;
  } catch (error) {
    showAlert(`Unable to ${status} this monthly payment: ${error.message}`);
    button.disabled = false;
    return;
  }
  try {
    await loadMonthlyPayments();
  } catch (error) {
    showAlert(`The monthly payment review was saved, but the list could not refresh: ${error.message}`);
  }
}

async function loadDeletionRequests() {
  const container = document.getElementById("staff-deletion-requests");
  const count = document.getElementById("deletion-request-count");
  count.textContent = "Loading account requests…";
  const { data: requests, error } = await supabaseClient
    .from("account_deletion_requests")
    .select("id, user_id, email, status, created_at")
    .eq("status", "pending")
    .order("created_at", { ascending: false });
  if (error) throw error;
  count.textContent = `${requests.length} pending account deletion request${requests.length === 1 ? "" : "s"}`;
  if (!requests.length) {
    container.innerHTML = '<p class="resource-empty">No pending account deletion requests.</p>';
    return;
  }
  const profileIds = [...new Set(requests.map((request) => request.user_id))];
  const { data: profiles, error: profileError } = await supabaseClient
    .from("profiles")
    .select("id, full_name")
    .in("id", profileIds);
  if (profileError) throw profileError;
  const namesById = new Map((profiles || []).map((profile) => [profile.id, profile.full_name]));
  container.innerHTML = requests.map((request) => `
    <article class="review-card" data-deletion-request-id="${escapeHTML(request.id)}">
      <header>
        <strong>${escapeHTML(namesById.get(request.user_id) || "Student account")}</strong>
        <span class="application-status">${escapeHTML(request.status)}</span>
      </header>
      <p>Email: ${escapeHTML(request.email || "Unavailable")} · Submitted ${escapeHTML(dateLabel(request.created_at))}</p>
      <p>Auth user ID: ${escapeHTML(request.user_id)}</p>
      <label class="review-note-label">Optional response note<input class="review-note-input" type="text" maxlength="500" placeholder="Reason if declining"></label>
      <div class="review-actions">
        <button type="button" data-deletion-status="declined">Decline request</button>
      </div>
    </article>
  `).join("");
  container.querySelectorAll("[data-deletion-status]").forEach((button) => {
    button.addEventListener("click", async () => reviewDeletionRequest(
      button.closest("[data-deletion-request-id]"),
      button
    ));
  });
}

async function reviewDeletionRequest(card, button) {
  if (!window.confirm("Decline this student account deletion request?")) return;
  clearAlert();
  button.disabled = true;
  try {
    const { error } = await supabaseClient.rpc("review_account_deletion_request", {
      p_request_id: card.dataset.deletionRequestId,
      p_status: "declined",
      p_reviewer_note: card.querySelector(".review-note-input")?.value.trim() || null,
    });
    if (error) throw error;
  } catch (error) {
    showAlert(`Unable to decline the account deletion request: ${error.message}`);
    button.disabled = false;
    return;
  }
  try {
    await loadDeletionRequests();
  } catch (error) {
    showAlert(`The request was declined, but the list could not refresh: ${error.message}`);
  }
}

async function loadMaterials() {
  const container = document.getElementById("staff-materials");
  const { data: materials, error } = await supabaseClient
    .from("course_materials")
    .select("id, course_code, kind, title, url, starts_at, month_key, notes_path, created_at")
    .order("created_at", { ascending: false });
  if (error) throw error;
  const rows = await Promise.all(materials.map(async (material) => {
    let notesUrl = "";
    let notesError = "";
    if (material.notes_path) {
      try {
        const { data, error: signedError } = await supabaseClient.storage
          .from(NOTES_BUCKET)
          .createSignedUrl(material.notes_path, 300);
        if (signedError) throw signedError;
        notesUrl = data.signedUrl;
      } catch (error) {
        notesError = error.message || "PDF notes could not be opened.";
      }
    }
    return { material, notesUrl, notesError };
  }));
  container.innerHTML = rows.length
    ? rows.map(({ material, notesUrl, notesError }) => `
        <article class="material-row" data-material-id="${escapeHTML(material.id)}">
          <div>
            <strong>${escapeHTML(material.title)}</strong>
            <p>${escapeHTML(COURSE_NAMES[material.course_code] || material.course_code)} · ${material.kind === "live_class" ? "Live class" : `Recording · ${escapeHTML(material.month_key || "")}`}${material.starts_at ? ` · ${escapeHTML(dateLabel(material.starts_at, material.kind !== "recording"))}` : ""}</p>
            <a class="review-proof" href="${escapeHTML(material.url)}" target="_blank" rel="noopener noreferrer">Open link ↗</a>
            ${notesUrl ? `<br><a class="review-proof" href="${escapeHTML(notesUrl)}" target="_blank" rel="noopener noreferrer">Open private PDF notes ↗</a>` : ""}
            ${notesError ? `<p role="status">PDF notes unavailable: ${escapeHTML(notesError)}</p>` : ""}
          </div>
          <button class="material-delete" type="button" data-delete-material>Remove</button>
        </article>
      `).join("")
    : '<p class="resource-empty">No classes or recordings have been published yet.</p>';

  container.querySelectorAll("[data-delete-material]").forEach((button) => {
    button.addEventListener("click", async () => {
      const row = button.closest("[data-material-id]");
      if (!window.confirm("Remove this course material for eligible students?")) return;
      button.disabled = true;
      try {
        const { data: material, error: readError } = await supabaseClient
          .from("course_materials")
          .select("notes_path")
          .eq("id", row.dataset.materialId)
          .single();
        if (readError) throw readError;
        const { error: deleteError } = await supabaseClient
          .from("course_materials")
          .delete()
          .eq("id", row.dataset.materialId);
        if (deleteError) throw deleteError;
        let cleanupWarning = "";
        if (material.notes_path) {
          const { error: storageError } = await supabaseClient.storage
            .from(NOTES_BUCKET)
            .remove([material.notes_path]);
          if (storageError) cleanupWarning = `Material removed, but the private PDF could not be deleted: ${storageError.message}`;
        }
        await loadMaterials();
        if (cleanupWarning) showAlert(cleanupWarning);
      } catch (error) {
        showAlert(`Unable to remove the class link: ${error.message}`);
        button.disabled = false;
      }
    });
  });
}

async function handleMaterial(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('button[type="submit"]');
  const status = document.getElementById("material-status");
  status.textContent = "";
  button.disabled = true;
  button.dataset.originalText = button.textContent;
  button.textContent = "Publishing…";
  let uploadedNotesPath = null;
  let materialSaved = false;
  try {
    if (!currentUser || !["staff", "admin"].includes(currentProfile?.role)) {
      throw new Error("An authorised academy staff account is required.");
    }
    const values = new FormData(form);
    const courseCode = String(values.get("course_code") || "");
    if (!Object.hasOwn(COURSE_NAMES, courseCode)) throw new Error("Choose a valid course.");
    const url = new URL(values.get("url"));
    if (url.protocol !== "https:") throw new Error("Use a secure HTTPS link for the class or recording.");
    const kind = values.get("kind");
    if (courseCode === "level-01" && ["live_class", "recording"].includes(kind)) {
      throw new Error("Level 01 is physical only. Online classes and recordings can only be published for Level 02.");
    }
    const startsAtValue = String(values.get("starts_at") || "");
    if (kind === "recording" && !startsAtValue) {
      throw new Error("Choose the date when the recorded class took place.");
    }
    const startsAt = startsAtValue
      ? new Date(kind === "recording" ? `${startsAtValue}T12:00:00` : startsAtValue).toISOString()
      : null;
    const monthKey = kind === "recording" ? String(values.get("month_key") || "") : null;
    const notesFile = values.get("notes_pdf");
    if (kind === "recording" && !/^\d{4}-(0[1-9]|1[0-2])$/.test(monthKey || "")) {
      throw new Error("Choose the month for this recording.");
    }
    let notesPath = null;
    if (kind === "recording" && (!(notesFile instanceof File) || notesFile.size === 0)) {
      throw new Error("Choose the PDF notes for this monthly recording.");
    }
    if (kind === "recording" && notesFile instanceof File && notesFile.size > 0) {
      if ((notesFile.type && notesFile.type.toLowerCase() !== "application/pdf") ||
          (!notesFile.type && !notesFile.name.toLowerCase().endsWith(".pdf"))) {
        throw new Error("Upload PDF notes in PDF format.");
      }
      if (notesFile.size > 20 * 1024 * 1024) throw new Error("PDF notes must be 20 MB or smaller.");
      uploadedNotesPath = `${currentUser.id}/${courseCode}/${monthKey}/${crypto.randomUUID()}.pdf`;
      const { error: uploadError } = await supabaseClient.storage
        .from(NOTES_BUCKET)
        .upload(uploadedNotesPath, notesFile, { contentType: "application/pdf", upsert: false });
      if (uploadError) throw uploadError;
      notesPath = uploadedNotesPath;
    }
    const { error } = await supabaseClient.from("course_materials").insert({
      course_code: courseCode,
      kind,
      title: String(values.get("title")).trim(),
      url: url.toString(),
      description: String(values.get("description") || "").trim(),
      starts_at: startsAt,
      month_key: monthKey,
      notes_path: notesPath,
      created_by: currentUser.id,
    });
    if (error) throw error;
    materialSaved = true;
    uploadedNotesPath = null;
    form.reset();
    updateMaterialFields();
    status.textContent = "The course material was published for students with an approved course registration.";
    try {
      await loadMaterials();
    } catch (refreshError) {
      status.textContent = `The material was published, but the list could not refresh: ${refreshError.message}`;
    }
  } catch (error) {
    let message = error.message || "Could not publish the class or recording link.";
    if (uploadedNotesPath) {
      const { error: cleanupError } = await supabaseClient.storage.from(NOTES_BUCKET).remove([uploadedNotesPath]);
      if (cleanupError) message += ` Uploaded PDF could not be removed from temporary storage: ${cleanupError.message}`;
    }
    status.textContent = materialSaved
      ? `The material was published, but a follow-up action failed: ${message}`
      : message;
  } finally {
    button.disabled = false;
    button.textContent = button.dataset.originalText || "Share with approved students";
    delete button.dataset.originalText;
  }
}

function updateMaterialFields() {
  const form = document.getElementById("material-form");
  const kind = form.querySelector('[name="kind"]').value;
  const isRecording = kind === "recording";
  const isOnlineMaterial = kind === "live_class" || isRecording;
  const courseSelect = form.querySelector('[name="course_code"]');
  const levelOneOption = courseSelect.querySelector('option[value="level-01"]');
  levelOneOption.disabled = isOnlineMaterial;
  if (isOnlineMaterial && courseSelect.value === "level-01") courseSelect.value = "level-02";
  const dateInput = form.querySelector('[name="starts_at"]');
  document.getElementById("material-date-label").textContent = isRecording
    ? "Recording class date"
    : "Class date and time (optional)";
  dateInput.type = isRecording ? "date" : "datetime-local";
  dateInput.required = isRecording;
  document.getElementById("recording-fields").hidden = !isRecording;
  form.querySelector('[name="month_key"]').required = isRecording;
  form.querySelector('[name="notes_pdf"]').required = isRecording;
}

async function verifyStaffSession() {
  if (!configured || !supabaseClient) {
    setGateMessage("Staff access is not configured. Add the Supabase project URL and publishable key to the public frontend configuration.");
    return;
  }
  const { data, error } = await supabaseClient.auth.getSession();
  if (error) throw error;
  if (!data.session?.user) {
    setGateMessage("Sign in with an invited staff or administrator account to continue.");
    return;
  }
  const { data: profile, error: profileError } = await supabaseClient
    .from("profiles")
    .select("id, full_name, role")
    .eq("id", data.session.user.id)
    .maybeSingle();
  if (profileError) throw profileError;
  if (!profile || !["staff", "admin"].includes(profile.role)) {
    const { error: signOutError } = await supabaseClient.auth.signOut();
    if (signOutError) throw signOutError;
    setGateMessage("This account does not have staff access. Sign in with an invited academy staff account.");
    return;
  }

  currentUser = data.session.user;
  currentProfile = profile;
  document.getElementById("staff-gate").hidden = true;
  document.getElementById("staff-dashboard").hidden = false;
  document.getElementById("staff-email").textContent = currentUser.email || profile.full_name || "Academy staff";
  document.getElementById("staff-role").textContent = profile.role;
  const results = await Promise.allSettled([
    loadApplications(),
    loadMonthlyPayments(),
    loadDeletionRequests(),
    loadMaterials(),
  ]);
  const failures = results
    .filter((result) => result.status === "rejected")
    .map((result) => result.reason?.message || "A dashboard section could not be loaded.");
  if (failures.length) showAlert(`Dashboard data could not be fully loaded: ${failures.join(" ")}`);
}

function initStaffDashboard() {
  document.getElementById("staff-sign-out").addEventListener("click", async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      const { error } = await supabaseClient.auth.signOut();
      if (error) throw error;
      window.location.replace("../lms.html#staff-portal");
    } catch (error) {
      showAlert(`Could not sign out: ${error.message}`);
      button.disabled = false;
    }
  });
  document.getElementById("refresh-applications").addEventListener("click", async () => {
    clearAlert();
    try {
      await loadApplications();
    } catch (error) {
      showAlert(`Unable to load registrations: ${error.message}`);
    }
  });
  document.getElementById("refresh-monthly-payments").addEventListener("click", async () => {
    clearAlert();
    try {
      await loadMonthlyPayments();
    } catch (error) {
      showAlert(`Unable to load monthly payments: ${error.message}`);
    }
  });
  document.getElementById("refresh-deletion-requests").addEventListener("click", async () => {
    clearAlert();
    try {
      await loadDeletionRequests();
    } catch (error) {
      showAlert(`Unable to load account deletion requests: ${error.message}`);
    }
  });
  document.getElementById("material-form").addEventListener("submit", handleMaterial);
  document.querySelector('#material-form [name="kind"]').addEventListener("change", updateMaterialFields);
  updateMaterialFields();
  updateMaterialFields();
}

initStaffDashboard();
verifyStaffSession().catch((error) => {
  setGateMessage(`Unable to verify your staff account: ${error.message || "Please try again."}`);
});
