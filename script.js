import { initializeApp } from "https://www.gstatic.com/firebasejs/11.4.0/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signOut
} from "https://www.gstatic.com/firebasejs/11.4.0/firebase-auth.js";
import {
  getFirestore,
  collection,
  getDocs,
  getDoc,
  addDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  doc,
  query,
  orderBy,
  limit,
  onSnapshot,
  serverTimestamp,
  runTransaction,
  writeBatch
} from "https://www.gstatic.com/firebasejs/11.4.0/firebase-firestore.js";
import {
  getLanguage,
  setLanguage,
  t,
  getDateLocale,
  applyStaticTranslations
} from "./i18n.js";
import {
  buildSafeDocId,
  generateComponentsCsv,
  parseCsvText,
  groupRowsToComponents,
  computeImportDiff,
  getExportFilename,
  downloadCsvFile
} from "./csv-utils.js";

// For Firebase JS SDK v7.20.0 and later, measurementId is optional
const firebaseConfig = {
  apiKey: "AIzaSyA5CpyDWzFGx3Hwh8Ng7AdP-O5cfs1OTcU",
  authDomain: "component-inventory-v2.firebaseapp.com",
  projectId: "component-inventory-v2",
  storageBucket: "component-inventory-v2.firebasestorage.app",
  messagingSenderId: "132155124654",
  appId: "1:132155124654:web:bf0fe28ef4702f7443763f",
  measurementId: "G-CHXJVGZ1N3"
};

// Tempel URL Web App Google Apps Script di sini agar pendaftar baru mengirim email ke admin
// Kosongkan ("") jika notifikasi email belum diaktifkan
const ADMIN_NOTIFY_WEBHOOK_URL = "https://script.google.com/macros/s/AKfycbyeT6cmMoDmGjsnKitFjLvJwVOjNRiGJGDTf3b6_WMB14m8f6Cook2rZRYa9i0XZPGJsw/exec"; //[cite: 5]

const MAX_LOG_ENTRIES = 100;
const MAX_BATCH_OPS = 450;
const RESULTS_PAGE_SIZE = 50;

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const componentsCol = collection(db, "components");
const usersCol = collection(db, "users");
const logsCol = collection(db, "transactionLogs");

// State aplikasi
let cachedComponents = null;
let cachedUsers = [];
let cachedLogs = [];
let activeFilter = "all";
let searchQuery = "";
let visibleResultsLimit = RESULTS_PAGE_SIZE;
let isAdminModeActive = false;
let currentUser = null;
let currentUserProfile = null;
let activeModalTarget = null; // { componentId, location, initialQty }
let isLocationRevealedInModal = false;
let isRegistering = false;
let unsubscribeUsers = null;
let isInitialUsersSnapshot = true;
let knownPendingUids = new Set();
let toastTimer = null;
let currentAuthTab = "login";
let csvImportState = null; // { importedMap, validRows, skippedRows, diff }
let isCsvBusy = false;
let selectedDeleteItem = null;
let selectedDeleteLocations = new Set();
let pendingAddLocation = null; // { docId, partNumber, existingData, newLocations, skippedLocations }
let matchedExistingItem = null;
let isAddItemBusy = false;
let isEditItemBusy = false;
let isDeleteBusy = false;
let selectedEditItem = null;

const MAX_DELETE_LIST_ITEMS = 50;

// Elemen DOM Topbar & Sesi
const topbarSession = document.getElementById("topbarSession");
const userEmailLabel = document.getElementById("userEmailLabel");
const userRoleBadge = document.getElementById("userRoleBadge");
const logoutBtn = document.getElementById("logoutBtn");
const openLoginBtn = document.getElementById("openLoginBtn");
const openLogsBtn = document.getElementById("openLogsBtn");
const logsCountBadge = document.getElementById("logsCountBadge");
const adminMenuWrap = document.getElementById("adminMenuWrap");
const adminMenuToggleBtn = document.getElementById("adminMenuToggleBtn");
const adminMenuDropdown = document.getElementById("adminMenuDropdown");
const adminMenuPendingBadge = document.getElementById("adminMenuPendingBadge");
const manageUsersBtn = document.getElementById("manageUsersBtn");
const pendingUsersBadge = document.getElementById("pendingUsersBadge");
const adminToggleWrap = document.getElementById("adminToggleWrap");
const adminModeToggle = document.getElementById("adminModeToggle");
const accountStatusBanner = document.getElementById("accountStatusBanner");
const adminPendingBanner = document.getElementById("adminPendingBanner");

// Elemen DOM Login & Register
const loginSection = document.getElementById("loginSection");
const closeLoginBtn = document.getElementById("closeLoginBtn");
const tabLoginBtn = document.getElementById("tabLoginBtn");
const tabRegisterBtn = document.getElementById("tabRegisterBtn");
const authPanelTitle = document.getElementById("authPanelTitle");
const authPanelSubtitle = document.getElementById("authPanelSubtitle");

const loginForm = document.getElementById("loginForm");
const loginEmail = document.getElementById("loginEmail");
const loginPassword = document.getElementById("loginPassword");
const openForgotPasswordBtn = document.getElementById("openForgotPasswordBtn");
const loginSubmitBtn = document.getElementById("loginSubmitBtn");
const loginError = document.getElementById("loginError");
const cancelLoginBtn = document.getElementById("cancelLoginBtn");

// Elemen DOM Modal Lupa Password
const forgotPasswordModal = document.getElementById("forgotPasswordModal");
const closeForgotModalBtn = document.getElementById("closeForgotModalBtn");
const cancelForgotModalBtn = document.getElementById("cancelForgotModalBtn");
const forgotPasswordForm = document.getElementById("forgotPasswordForm");
const forgotEmailInput = document.getElementById("forgotEmailInput");
const forgotPasswordError = document.getElementById("forgotPasswordError");
const forgotPasswordSuccess = document.getElementById("forgotPasswordSuccess");
const sendResetEmailBtn = document.getElementById("sendResetEmailBtn");

const registerForm = document.getElementById("registerForm");
const registerName = document.getElementById("registerName");
const registerEmail = document.getElementById("registerEmail");
const registerPassword = document.getElementById("registerPassword");
const registerPasswordConfirm = document.getElementById("registerPasswordConfirm");
const togglePasswordButtons = document.querySelectorAll(".toggle-password-btn");
const registerSubmitBtn = document.getElementById("registerSubmitBtn");
const registerError = document.getElementById("registerError");
const cancelRegisterBtn = document.getElementById("cancelRegisterBtn");

// Elemen DOM Pencarian & Statistik
const searchInput = document.getElementById("searchInput");
const clearSearchBtn = document.getElementById("clearSearchBtn");
const resultsContainer = document.getElementById("resultsContainer");
const resultsPagination = document.getElementById("resultsPagination");
const showMoreResultsBtn = document.getElementById("showMoreResultsBtn");
const resultCount = document.getElementById("resultCount");
const filterPills = document.querySelectorAll(".pill");

const statTotalSku = document.getElementById("statTotalSku");
const statLowStock = document.getElementById("statLowStock");
const statOutOfStock = document.getElementById("statOutOfStock");

// Elemen Modal Update Qty
const updateModal = document.getElementById("updateModal");
const modalSubtitle = document.getElementById("modalSubtitle");
const modalLocationSelect = document.getElementById("modalLocationSelect");
const modalLocation = document.getElementById("modalLocation");
const modalCurrentQty = document.getElementById("modalCurrentQty");
const updateStockForm = document.getElementById("updateStockForm");
const qtyAmountInput = document.getElementById("qtyAmountInput");
const previewNewQty = document.getElementById("previewNewQty");
const closeModalBtn = document.getElementById("closeModalBtn");
const cancelModalBtn = document.getElementById("cancelModalBtn");
const saveStockBtn = document.getElementById("saveStockBtn");
const modeSelector = document.querySelector(".mode-selector");
const modeRadios = document.querySelectorAll('input[name="adjustMode"]');
const setModeRadio = document.querySelector('input[name="adjustMode"][value="set"]');
const setModeLabel = document.getElementById("setModeLabel");
const setModeHint = document.getElementById("setModeHint");

// Elemen Modal Log & Kelola User
const logsModal = document.getElementById("logsModal");
const closeLogsModalBtn = document.getElementById("closeLogsModalBtn");
const logsListContainer = document.getElementById("logsListContainer");

const usersModal = document.getElementById("usersModal");
const closeUsersModalBtn = document.getElementById("closeUsersModalBtn");
const usersListContainer = document.getElementById("usersListContainer");

// Elemen Modal CSV (Khusus Admin)
const openCsvModalBtn = document.getElementById("openCsvModalBtn");
const csvModal = document.getElementById("csvModal");
const closeCsvModalBtn = document.getElementById("closeCsvModalBtn");
const cancelCsvModalBtn = document.getElementById("cancelCsvModalBtn");
const csvExportBtn = document.getElementById("csvExportBtn");
const csvQuickBackupBtn = document.getElementById("csvQuickBackupBtn");
const csvFileInput = document.getElementById("csvFileInput");
const csvModeRadios = document.querySelectorAll('input[name="csvImportMode"]');
const csvModeDesc = document.getElementById("csvModeDesc");
const csvDiffBox = document.getElementById("csvDiffBox");
const csvDiffRows = document.getElementById("csvDiffRows");
const csvDiffUniqueSkus = document.getElementById("csvDiffUniqueSkus");
const csvDiffCreate = document.getElementById("csvDiffCreate");
const csvDiffUpdate = document.getElementById("csvDiffUpdate");
const csvDiffDelete = document.getElementById("csvDiffDelete");
const csvDiffDeleteStat = document.getElementById("csvDiffDeleteStat");
const csvSkippedWarning = document.getElementById("csvSkippedWarning");
const csvImportError = document.getElementById("csvImportError");
const csvReplaceGuard = document.getElementById("csvReplaceGuard");
const csvReplaceWarningText = document.getElementById("csvReplaceWarningText");
const csvReplaceCheckbox = document.getElementById("csvReplaceCheckbox");
const csvReplaceInput = document.getElementById("csvReplaceInput");
const csvRunImportBtn = document.getElementById("csvRunImportBtn");

// Elemen Dialog Hasil Export / Import CSV
const csvResultModal = document.getElementById("csvResultModal");
const csvResultHeader = document.getElementById("csvResultHeader");
const csvResultTitle = document.getElementById("csvResultTitle");
const csvResultMessage = document.getElementById("csvResultMessage");
const csvResultOkBtn = document.getElementById("csvResultOkBtn");

// Elemen Modal Create New Item & Delete Item (Khusus Admin)
const openAddItemModalBtn = document.getElementById("openAddItemModalBtn");
const addItemModal = document.getElementById("addItemModal");
const closeAddItemModalBtn = document.getElementById("closeAddItemModalBtn");
const cancelAddItemBtn = document.getElementById("cancelAddItemBtn");
const addItemForm = document.getElementById("addItemForm");
const addPartNumber = document.getElementById("addPartNumber");
const addEngPartNumber = document.getElementById("addEngPartNumber");
const addExistingItemHint = document.getElementById("addExistingItemHint");
const addExistingLocsList = document.getElementById("addExistingLocsList");
const addDescription = document.getElementById("addDescription");
const addUom = document.getElementById("addUom");
const addMinStock = document.getElementById("addMinStock");
const addLocationRowBtn = document.getElementById("addLocationRowBtn");
const addLocationsList = document.getElementById("addLocationsList");
const addItemError = document.getElementById("addItemError");
const saveAddItemBtn = document.getElementById("saveAddItemBtn");

const openEditItemModalBtn = document.getElementById("openEditItemModalBtn");
const editItemModal = document.getElementById("editItemModal");
const closeEditItemModalBtn = document.getElementById("closeEditItemModalBtn");
const cancelEditItemBtn = document.getElementById("cancelEditItemBtn");
const editSearchStep = document.getElementById("editSearchStep");
const editSearchInput = document.getElementById("editSearchInput");
const editSearchMeta = document.getElementById("editSearchMeta");
const editItemList = document.getElementById("editItemList");
const editItemForm = document.getElementById("editItemForm");
const editSelectedLabel = document.getElementById("editSelectedLabel");
const editChangeItemBtn = document.getElementById("editChangeItemBtn");
const editPartNumber = document.getElementById("editPartNumber");
const editEngPartNumber = document.getElementById("editEngPartNumber");
const editDescription = document.getElementById("editDescription");
const editUom = document.getElementById("editUom");
const editMinStock = document.getElementById("editMinStock");
const editAddLocationRowBtn = document.getElementById("editAddLocationRowBtn");
const editLocationsList = document.getElementById("editLocationsList");
const editItemError = document.getElementById("editItemError");
const saveEditItemBtn = document.getElementById("saveEditItemBtn");

const openDeleteItemModalBtn = document.getElementById("openDeleteItemModalBtn");
const deleteItemModal = document.getElementById("deleteItemModal");
const closeDeleteItemModalBtn = document.getElementById("closeDeleteItemModalBtn");
const cancelDeleteItemBtn = document.getElementById("cancelDeleteItemBtn");
const deleteSearchInput = document.getElementById("deleteSearchInput");
const deleteSearchMeta = document.getElementById("deleteSearchMeta");
const deleteItemList = document.getElementById("deleteItemList");
const deleteConfirmBox = document.getElementById("deleteConfirmBox");
const deleteLocationsWrap = document.getElementById("deleteLocationsWrap");
const deleteSelectAllLocsBtn = document.getElementById("deleteSelectAllLocsBtn");
const deleteLocationsList = document.getElementById("deleteLocationsList");
const deleteConfirmWarning = document.getElementById("deleteConfirmWarning");
const deleteConfirmCheckbox = document.getElementById("deleteConfirmCheckbox");
const confirmDeleteItemBtn = document.getElementById("confirmDeleteItemBtn");

// Elemen Dialog Konfirmasi Tambah Lokasi Baru (Create New Item)
const addLocationConfirmModal = document.getElementById("addLocationConfirmModal");
const addLocConfirmMessage = document.getElementById("addLocConfirmMessage");
const addLocConfirmDetails = document.getElementById("addLocConfirmDetails");
const addLocCancelBtn = document.getElementById("addLocCancelBtn");
const addLocConfirmBtn = document.getElementById("addLocConfirmBtn");

const langButtons = document.querySelectorAll(".lang-btn");

const toastEl = document.getElementById("toast");

// --- Helper Functions ---

function normalize(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[\s\-_.\/]/g, "");
}

function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}

function getTotalQty(component) {
  return (component.stocks || []).reduce((sum, s) => sum + Number(s.qty || 0), 0);
}

function getStockStatus(qty, minStock) {
  if (qty <= 0) return { key: "empty", label: t("status.empty"), className: "status-empty" };
  if (qty <= minStock) return { key: "low", label: t("status.low"), className: "status-low" };
  return { key: "safe", label: t("status.safe"), className: "status-safe" };
}

function showToast(message) {
  toastEl.textContent = message;
  toastEl.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.classList.add("hidden");
  }, 3500);
}

function hasActiveKeyword() {
  return searchQuery.trim().length > 0;
}

function isApprovedUser() {
  return Boolean(currentUser && currentUserProfile && currentUserProfile.status === "approved");
}

function isAdminAccount() {
  return Boolean(isApprovedUser() && currentUserProfile.role === "admin");
}

function canUseSetMode() {
  return Boolean(isAdminAccount() && isAdminModeActive);
}

function getActiveUsername() {
  if (!currentUser) return "-";
  return currentUserProfile?.name || currentUserProfile?.email || currentUser.email || "-";
}

function mapModeToAction(mode) {
  if (mode === "out") return "took";
  if (mode === "in") return "added";
  return "set";
}

function formatLogDate(timestamp) {
  if (!timestamp) return t("logs.justNow");
  const date = typeof timestamp.toDate === "function" ? timestamp.toDate() : new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleString(getDateLocale(), {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  });
}

function formatAuthError(code) {
  switch (code) {
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return t("auth.error.invalidCredential");
    case "auth/email-already-in-use":
      return t("auth.error.emailInUse");
    case "auth/weak-password":
      return t("auth.error.weakPassword");
    case "auth/invalid-email":
      return t("auth.error.invalidEmail");
    case "auth/too-many-requests":
      return t("auth.error.tooManyRequests");
    case "auth/network-request-failed":
      return t("auth.error.networkFailed");
    default:
      return t("auth.error.default");
  }
}

// --- Kontrol Bahasa (EN / ID) ---

function syncLanguageSwitchUI(lang) {
  langButtons.forEach((btn) => {
    const isActive = btn.dataset.lang === lang;
    btn.classList.toggle("active", isActive);
    btn.setAttribute("aria-pressed", String(isActive));
  });
}

function syncPasswordToggleLabels() {
  togglePasswordButtons.forEach((btn) => {
    const targetId = btn.dataset.target;
    const input = document.getElementById(targetId);
    if (!input) return;
    const isVisible = input.type === "text";
    btn.setAttribute(
      "aria-label",
      isVisible ? t("auth.hidePasswordAria") : t("auth.showPasswordAria")
    );
  });
}

function syncAuthPanelText() {
  const isLogin = currentAuthTab === "login";
  authPanelTitle.textContent = isLogin ? t("auth.loginTitle") : t("auth.registerTitle");
  authPanelSubtitle.textContent = isLogin ? t("auth.loginSubtitle") : t("auth.registerSubtitle");
}

function applyLanguage(lang) {
  const activeLang = setLanguage(lang);
  applyStaticTranslations(document);
  syncLanguageSwitchUI(activeLang);
  syncPasswordToggleLabels();
  syncAuthPanelText();
  syncAuthUI();

  if (!updateModal.classList.contains("hidden") && activeModalTarget) {
    const component = cachedComponents?.find((c) => c.id === activeModalTarget.componentId);
    if (component) {
      rebuildModalLocationOptions(component, activeModalTarget.location);
      syncModalLocationInfo(true);
    }
  }
  if (!logsModal.classList.contains("hidden")) {
    renderLogsModalList();
  }
  if (!usersModal.classList.contains("hidden")) {
    renderUsersModalList();
  }
  if (!csvModal.classList.contains("hidden")) {
    syncCsvModalUI();
  }
  if (!addItemModal.classList.contains("hidden")) {
    syncAddLocationRowLabels();
    syncAddItemAutoFill();
  }
  if (!addLocationConfirmModal.classList.contains("hidden")) {
    renderAddLocationConfirmContent();
  }
  if (!editItemModal.classList.contains("hidden")) {
    renderEditItemList();
    syncEditLocationRowLabels();
    if (!isEditItemBusy) {
      saveEditItemBtn.textContent = t("editItem.saveBtn");
    }
  }
  if (!deleteItemModal.classList.contains("hidden")) {
    renderDeleteItemList();
    renderDeleteLocationsList();
    syncDeleteConfirmUI();
  }
}

// --- Kontrol Panel Login, Register & Lupa Password ---

function setPasswordVisibility(btn, isVisible) {
  const targetId = btn.dataset.target;
  const input = document.getElementById(targetId);
  if (!input) return;

  input.type = isVisible ? "text" : "password";
  btn.setAttribute("aria-pressed", String(isVisible));
  btn.setAttribute(
    "aria-label",
    isVisible ? t("auth.hidePasswordAria") : t("auth.showPasswordAria")
  );

  const eyeIcon = btn.querySelector(".icon-eye");
  const eyeOffIcon = btn.querySelector(".icon-eye-off");
  if (eyeIcon) eyeIcon.classList.toggle("hidden", isVisible);
  if (eyeOffIcon) eyeOffIcon.classList.toggle("hidden", !isVisible);
}

function resetPasswordVisibility() {
  togglePasswordButtons.forEach((btn) => setPasswordVisibility(btn, false));
}

function resetAuthForms() {
  loginForm.reset();
  registerForm.reset();
  resetPasswordVisibility();
  loginError.textContent = "";
  loginError.classList.add("hidden");
  registerError.textContent = "";
  registerError.classList.add("hidden");
}

function switchAuthTab(mode) {
  resetAuthForms();
  currentAuthTab = mode === "register" ? "register" : "login";

  const isLogin = currentAuthTab === "login";
  tabLoginBtn.classList.toggle("active", isLogin);
  tabLoginBtn.setAttribute("aria-selected", String(isLogin));
  tabRegisterBtn.classList.toggle("active", !isLogin);
  tabRegisterBtn.setAttribute("aria-selected", String(!isLogin));

  loginForm.classList.toggle("hidden", !isLogin);
  registerForm.classList.toggle("hidden", isLogin);

  syncAuthPanelText();
  if (isLogin) {
    loginEmail.focus();
  } else {
    registerName.focus();
  }
}

function openLoginPanel(defaultTab = "login") {
  loginSection.classList.remove("hidden");
  switchAuthTab(defaultTab);
}

function closeLoginPanel() {
  resetAuthForms();
  loginSection.classList.add("hidden");
}

function openForgotPasswordModal() {
  forgotPasswordForm.reset();
  forgotEmailInput.value = loginEmail.value.trim();
  forgotPasswordError.textContent = "";
  forgotPasswordError.classList.add("hidden");
  forgotPasswordSuccess.textContent = "";
  forgotPasswordSuccess.classList.add("hidden");
  forgotPasswordModal.classList.remove("hidden");
  forgotEmailInput.focus();
}

function closeForgotPasswordModal() {
  forgotPasswordModal.classList.add("hidden");
  forgotPasswordForm.reset();
  forgotPasswordError.textContent = "";
  forgotPasswordError.classList.add("hidden");
  forgotPasswordSuccess.textContent = "";
  forgotPasswordSuccess.classList.add("hidden");
}

// --- Notifikasi Email Admin (Google Apps Script Webhook) ---

async function notifyAdminNewRegistration({ name, email, uid }) {
  if (!ADMIN_NOTIFY_WEBHOOK_URL) {
    console.info("ADMIN_NOTIFY_WEBHOOK_URL belum diisi; notifikasi email dilewati.");
    return;
  }

  try {
    await fetch(ADMIN_NOTIFY_WEBHOOK_URL, {
      method: "POST",
      mode: "no-cors",
      headers: {
        "Content-Type": "text/plain;charset=utf-8"
      },
      body: JSON.stringify({
        uid,
        name,
        email,
        registeredAt: new Date().toLocaleString("id-ID", {
          day: "2-digit",
          month: "short",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit"
        })
      })
    });
  } catch (err) {
    console.error("Gagal mengirim notifikasi email ke admin:", err);
  }
}

// --- Profil User & Notifikasi Real-time Admin ---

async function ensureUserProfile(user, fallbackName = "") {
  const userRef = doc(db, "users", user.uid);
  const snap = await getDoc(userRef);

  if (snap.exists()) {
    return { uid: user.uid, ...snap.data() };
  }

  const newProfile = {
    uid: user.uid,
    email: user.email || "",
    name: fallbackName || (user.email ? user.email.split("@")[0] : "User"),
    role: "staff",
    status: "pending",
    createdAt: serverTimestamp(),
    approvedAt: null,
    approvedBy: null
  };

  await setDoc(userRef, newProfile);
  return newProfile;
}

function renderAdminPendingBanner(pendingUsers) {
  if (!isAdminAccount() || pendingUsers.length === 0) {
    adminPendingBanner.innerHTML = "";
    adminPendingBanner.classList.add("hidden");
    return;
  }

  const namesPreview = pendingUsers
    .slice(0, 2)
    .map((u) => escapeHtml(u.name || u.email || "User"))
    .join(", ");
  const extraCount =
    pendingUsers.length > 2
      ? t("banner.adminPendingExtra", { count: pendingUsers.length - 2 })
      : "";
  const bannerKey =
    pendingUsers.length === 1 ? "banner.adminPendingSingle" : "banner.adminPendingPlural";

  adminPendingBanner.innerHTML = `
    <span>
      ${t(bannerKey, {
        count: pendingUsers.length,
        names: `${namesPreview}${extraCount}`
      })}
    </span>
    <button type="button" class="btn-outline btn-sm" data-action="open-users-modal">${escapeHtml(t("banner.reviewUsers"))}</button>
  `;
  adminPendingBanner.classList.remove("hidden");
}

function unsubscribeAdminUsers() {
  if (typeof unsubscribeUsers === "function") {
    unsubscribeUsers();
    unsubscribeUsers = null;
  }
  cachedUsers = [];
  isInitialUsersSnapshot = true;
  knownPendingUids = new Set();
  pendingUsersBadge.classList.add("hidden");
  pendingUsersBadge.classList.remove("is-pulse");
  adminMenuPendingBadge.classList.add("hidden");
  adminMenuPendingBadge.classList.remove("is-pulse");
  adminPendingBanner.innerHTML = "";
  adminPendingBanner.classList.add("hidden");
}

function subscribeAdminUsers() {
  if (!isAdminAccount()) {
    unsubscribeAdminUsers();
    return;
  }

  if (unsubscribeUsers) return;

  isInitialUsersSnapshot = true;
  knownPendingUids = new Set();

  unsubscribeUsers = onSnapshot(
    usersCol,
    (snap) => {
      cachedUsers = snap.docs
        .map((d) => ({ uid: d.id, ...d.data() }))
        .sort((a, b) => {
          const order = { pending: 0, approved: 1, rejected: 2 };
          return (order[a.status] ?? 9) - (order[b.status] ?? 9);
        });

      const pendingUsers = cachedUsers.filter((u) => u.status === "pending");
      const pendingCount = pendingUsers.length;

      pendingUsersBadge.textContent = pendingCount;
      pendingUsersBadge.classList.toggle("hidden", pendingCount === 0);
      pendingUsersBadge.classList.toggle("is-pulse", pendingCount > 0);
      adminMenuPendingBadge.textContent = pendingCount;
      adminMenuPendingBadge.classList.toggle("hidden", pendingCount === 0);
      adminMenuPendingBadge.classList.toggle("is-pulse", pendingCount > 0);
      renderAdminPendingBanner(pendingUsers);

      if (!isInitialUsersSnapshot) {
        const newlyAdded = pendingUsers.filter((u) => !knownPendingUids.has(u.uid));
        if (newlyAdded.length > 0) {
          const label = newlyAdded[0].name || newlyAdded[0].email || "User";
          showToast(
            newlyAdded.length === 1
              ? t("toast.newApplicantSingle", { label })
              : t("toast.newApplicantPlural", { count: newlyAdded.length })
          );
        }
      }

      knownPendingUids = new Set(pendingUsers.map((u) => u.uid));
      isInitialUsersSnapshot = false;

      if (!usersModal.classList.contains("hidden")) {
        renderUsersModalList();
      }
    },
    (err) => {
      console.error("Gagal memantau daftar user secara real-time:", err);
    }
  );
}

// --- Log Transaksi (100 Terbaru) ---

async function refreshTransactionLogs() {
  if (!currentUser) {
    cachedLogs = [];
    logsCountBadge.classList.add("hidden");
    return;
  }

  try {
    const q = query(logsCol, orderBy("createdAt", "desc"), limit(MAX_LOG_ENTRIES));
    const snap = await getDocs(q);
    cachedLogs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));

    logsCountBadge.textContent = cachedLogs.length;
    logsCountBadge.classList.toggle("hidden", cachedLogs.length === 0);

    if (!logsModal.classList.contains("hidden")) {
      renderLogsModalList();
    }
  } catch (err) {
    console.error("Gagal memuat log transaksi:", err);
  }
}

async function trimOldLogsIfNeeded() {
  try {
    const q = query(logsCol, orderBy("createdAt", "desc"));
    const snap = await getDocs(q);
    if (snap.docs.length <= MAX_LOG_ENTRIES) return;

    const toDelete = snap.docs.slice(MAX_LOG_ENTRIES);
    await Promise.all(toDelete.map((d) => deleteDoc(doc(db, "transactionLogs", d.id))));
  } catch (err) {
    console.error("Gagal membersihkan log lama:", err);
  }
}

async function recordTransactionLog({ partNumber, action, location, amount, nextQty, uom }) {
  const payload = {
    createdAt: serverTimestamp(),
    username: getActiveUsername(),
    userEmail: currentUser?.email || "",
    partNumber,
    action,
    location,
    amount: Number(amount),
    nextQty: Number(nextQty),
    uom: uom || "pcs"
  };

  await addDoc(logsCol, payload);
  await trimOldLogsIfNeeded();
  await refreshTransactionLogs();
}

function renderLogsModalList() {
  if (!cachedLogs.length) {
    logsListContainer.innerHTML = `<p class="admin-hint">${escapeHtml(t("logs.empty"))}</p>`;
    return;
  }

  logsListContainer.innerHTML = cachedLogs
    .map((entry) => {
      const actionKey = entry.action === "added" ? "added" : entry.action === "set" ? "set" : "took";
      const actionLabel =
        actionKey === "added"
          ? t("logs.actionAdded")
          : actionKey === "set"
            ? t("logs.actionSet")
            : t("logs.actionTook");

      return `
        <div class="log-row">
          <div class="log-main">
            <div class="log-top-line">
              <span class="log-pn">${escapeHtml(entry.partNumber || "-")}</span>
              <span class="log-action-badge log-action-${actionKey}">${escapeHtml(actionLabel)}</span>
              <span class="location-badge">${escapeHtml(entry.location || "-")}</span>
            </div>
            <div class="log-meta-line">
              <span>${escapeHtml(t("logs.metaUser"))} <strong>${escapeHtml(entry.username || "-")}</strong></span>
              <span>${escapeHtml(t("logs.metaQty"))} <strong>${Number(entry.amount || 0)}</strong> ${escapeHtml(entry.uom || "pcs")}</span>
              <span>${escapeHtml(t("logs.metaFinalStock"))} <strong>${Number(entry.nextQty ?? 0)}</strong> ${escapeHtml(entry.uom || "pcs")}</span>
            </div>
          </div>
          <div class="log-right">
            <span>${escapeHtml(formatLogDate(entry.createdAt))}</span>
          </div>
        </div>
      `;
    })
    .join("");
}

async function openLogsModal() {
  if (!currentUser) {
    openLoginPanel("login");
    return;
  }
  logsListContainer.innerHTML = `<p class="admin-hint">${escapeHtml(t("logs.loading"))}</p>`;
  logsModal.classList.remove("hidden");
  await refreshTransactionLogs();
  renderLogsModalList();
}

function closeLogsModal() {
  logsModal.classList.add("hidden");
}

function syncAuthUI() {
  const loggedIn = Boolean(currentUser);
  const approved = isApprovedUser();
  const admin = isAdminAccount();

  topbarSession.classList.toggle("hidden", !loggedIn);
  openLoginBtn.classList.toggle("hidden", loggedIn);
  openLogsBtn.classList.toggle("hidden", !loggedIn);
  adminToggleWrap.classList.toggle("hidden", !admin);
  manageUsersBtn.classList.toggle("hidden", !admin);
  openCsvModalBtn.classList.toggle("hidden", !admin);
  adminMenuWrap.classList.toggle("hidden", !admin);

  if (!admin) {
    closeAdminMenu();
    isAdminModeActive = false;
    adminModeToggle.checked = false;
  }

  if (loggedIn && currentUserProfile) {
    userEmailLabel.textContent = currentUserProfile.email || currentUser.email;
    userRoleBadge.className = "role-badge";

    if (currentUserProfile.status === "pending") {
      userRoleBadge.textContent = t("role.pending");
      userRoleBadge.classList.add("is-pending");
      accountStatusBanner.textContent = t("banner.pending");
      accountStatusBanner.classList.remove("hidden");
    } else if (currentUserProfile.status === "rejected") {
      userRoleBadge.textContent = t("role.inactive");
      userRoleBadge.classList.add("is-rejected");
      accountStatusBanner.textContent = t("banner.rejected");
      accountStatusBanner.classList.remove("hidden");
    } else {
      userRoleBadge.textContent = admin ? t("role.admin") : t("role.staff");
      accountStatusBanner.classList.add("hidden");
    }
  } else {
    userEmailLabel.textContent = "";
    userRoleBadge.textContent = "";
    accountStatusBanner.classList.add("hidden");
  }

  if (!loggedIn && !logsModal.classList.contains("hidden")) {
    closeLogsModal();
  }
  if (!approved && !updateModal.classList.contains("hidden")) {
    closeUpdateModal();
  }
  if (!admin && !usersModal.classList.contains("hidden")) {
    closeUsersModal();
  }
  if (!admin && !csvModal.classList.contains("hidden")) {
    closeCsvModal();
  }
  if (!admin && !csvResultModal.classList.contains("hidden")) {
    closeCsvResultAndParent();
  }
  if (!admin && !addItemModal.classList.contains("hidden")) {
    closeAddItemModal();
  }
  if (!admin && !addLocationConfirmModal.classList.contains("hidden")) {
    closeAddLocationConfirmModal();
  }
  if (!admin && !editItemModal.classList.contains("hidden")) {
    closeEditItemModal();
  }
  if (!admin && !deleteItemModal.classList.contains("hidden")) {
    closeDeleteItemModal();
  }

  subscribeAdminUsers();
  syncAdminSetModeState();
  renderResults();
}

// --- Komunikasi ke Firestore (Components) ---

async function loadAllComponents(forceRefresh = false) {
  if (cachedComponents && !forceRefresh) {
    return cachedComponents;
  }
  const snapshot = await getDocs(componentsCol);
  cachedComponents = snapshot.docs.map((d) => ({
    id: d.id,
    ...d.data()
  }));
  updateStatsFromCache();
  return cachedComponents;
}

function updateStatsFromCache() {
  if (!cachedComponents) return;
  let lowCount = 0;
  let emptyCount = 0;

  cachedComponents.forEach((item) => {
    const total = getTotalQty(item);
    if (total <= 0) emptyCount++;
    else if (total <= (item.minStock || 0)) lowCount++;
  });

  statTotalSku.textContent = cachedComponents.length;
  statLowStock.textContent = lowCount;
  statOutOfStock.textContent = emptyCount;
}

// --- Pencarian & Filter ---

function matchesSearch(component, rawQuery) {
  const trimmed = rawQuery.trim().toLowerCase();
  if (!trimmed) return false;

  const normQuery = normalize(trimmed);
  const fields = [
    component.partNumber || "",
    component.engPartNumber || "",
    component.description || ""
  ];

  return fields.some((field) => {
    const lower = field.toLowerCase();
    return lower.includes(trimmed) || (normQuery && normalize(field).includes(normQuery));
  });
}

function matchesFilter(component, filter) {
  if (filter === "all") return true;
  const total = getTotalQty(component);
  const status = getStockStatus(total, component.minStock || 0).key;
  return status === filter;
}

async function renderResults() {
  if (!hasActiveKeyword()) {
    resultCount.textContent = t("search.waiting");
    resultsPagination.classList.add("hidden");
    resultsContainer.innerHTML = `
      <div class="empty-state">
        <strong>${escapeHtml(t("search.emptyTitle"))}</strong>
        <p>${escapeHtml(t("search.emptyDesc"))}</p>
      </div>
    `;
    return;
  }

  resultCount.textContent = t("search.searching");

  try {
    const allItems = await loadAllComponents();
    const filtered = allItems.filter(
      (item) => matchesSearch(item, searchQuery) && matchesFilter(item, activeFilter)
    );

    if (filtered.length === 0) {
      resultCount.textContent = t("search.foundCount", { count: 0 });
      resultsPagination.classList.add("hidden");
      resultsContainer.innerHTML = `
        <div class="empty-state">
          <strong>${escapeHtml(t("search.notFoundTitle"))}</strong>
          <p>${escapeHtml(t("search.notFoundDesc"))}</p>
        </div>
      `;
      return;
    }

    const visibleItems = filtered.slice(0, visibleResultsLimit);
    const remaining = filtered.length - visibleItems.length;

    if (remaining > 0) {
      resultCount.textContent = t("search.showingCount", {
        shown: visibleItems.length,
        total: filtered.length
      });
      showMoreResultsBtn.textContent = t("search.showMore", {
        count: Math.min(RESULTS_PAGE_SIZE, remaining)
      });
      resultsPagination.classList.remove("hidden");
    } else {
      resultCount.textContent = t("search.foundCount", { count: filtered.length });
      resultsPagination.classList.add("hidden");
    }

    const allowEdit = isApprovedUser();

    resultsContainer.innerHTML = visibleItems
      .map((item) => {
        const minStock = Number(item.minStock || 0);
        const totalQty = getTotalQty(item);
        const totalStatus = getStockStatus(totalQty, minStock);

        let actionHtml = "";
        if (allowEdit) {
          actionHtml = `
            <button
              class="btn-edit-qty"
              data-action="open-modal"
              data-id="${escapeHtml(item.id)}"
            >${escapeHtml(t("card.processTransaction"))}</button>
          `;
        } else if (currentUser && currentUserProfile?.status === "pending") {
          actionHtml = `<span class="readonly-tag">${escapeHtml(t("card.pendingApproval"))}</span>`;
        } else {
          actionHtml = `<span class="readonly-tag">${escapeHtml(t("card.viewOnly"))}</span>`;
        }

        return `
          <article class="component-card">
            <div class="card-header">
              <div>
                <div class="pn-group">
                  <span class="part-number">${escapeHtml(item.partNumber)}</span>
                  <span class="eng-pn">EPN: ${escapeHtml(item.engPartNumber || "-")}</span>
                  <span class="status-badge ${totalStatus.className}">${escapeHtml(totalStatus.label)}</span>
                </div>
                <p class="item-desc">${escapeHtml(item.description)}</p>
              </div>
              <div class="card-summary-right">
                <div class="total-stock-box">
                  <span class="total-label">${escapeHtml(t("card.availableStock", { min: minStock }))}</span>
                  <span class="total-value ${totalStatus.key === "empty" ? "text-danger" : totalStatus.key === "low" ? "text-warning" : ""}">
                    ${totalQty} ${escapeHtml(item.uom || "pcs")}
                  </span>
                </div>
                ${actionHtml}
              </div>
            </div>
          </article>
        `;
      })
      .join("");
  } catch (err) {
    console.error("Firestore error:", err);
    resultCount.textContent = t("search.loadFailed");
    resultsPagination.classList.add("hidden");
    resultsContainer.innerHTML = `
      <div class="empty-state">
        <strong>${escapeHtml(t("search.firebaseErrorTitle"))}</strong>
        <p>${escapeHtml(t("search.firebaseErrorDesc"))}</p>
      </div>
    `;
  }
}

// --- Logika Mode Admin & Modal Update Qty ---

function syncAdminSetModeState() {
  const admin = isAdminAccount();
  const allowedSet = canUseSetMode();

  setModeLabel.classList.toggle("hidden", !admin);
  setModeHint.classList.toggle("hidden", !admin);
  modeSelector.classList.toggle("is-two-cols", !admin);

  setModeRadio.disabled = !allowedSet;
  setModeLabel.classList.toggle("is-disabled", !allowedSet);

  if (admin) {
    const labelSpan = setModeLabel.querySelector("span");
    if (allowedSet) {
      labelSpan.textContent = t("modal.modeSet");
      setModeLabel.title = t("modal.modeSetTitleActive");
      setModeHint.innerHTML = t("modal.setHintActive");
    } else {
      labelSpan.textContent = t("modal.modeSetLocked");
      setModeLabel.title = t("modal.modeSetTitleLocked");
      setModeHint.innerHTML = t("modal.setHintLocked");
    }
  }

  if (!allowedSet && setModeRadio.checked) {
    document.querySelector('input[name="adjustMode"][value="out"]').checked = true;
  }

  updateModalPreview();
}

function findStockEntry(componentId, location) {
  if (!cachedComponents) return null;
  const component = cachedComponents.find((c) => c.id === componentId);
  if (!component) return null;
  const stock = (component.stocks || []).find((s) => s.location === location);
  if (!stock) return null;
  return { component, stock };
}

function rebuildModalLocationOptions(component, selectedLocation) {
  const stocks = component?.stocks || [];
  const uom = escapeHtml(component.uom || "pcs");
  const placeholderOption = `<option value="" disabled>${escapeHtml(t("modal.locationPlaceholder"))}</option>`;

  modalLocationSelect.innerHTML =
    placeholderOption +
    stocks
      .map((s) => {
        const locLabel = isLocationRevealedInModal
          ? escapeHtml(s.location)
          : escapeHtml(t("modal.hiddenLocation"));
        return `<option value="${escapeHtml(s.location)}">${locLabel} - (${escapeHtml(t("modal.stockOption"))}: ${Number(s.qty || 0)} ${uom})</option>`;
      })
      .join("");

  if (selectedLocation && stocks.some((s) => s.location === selectedLocation)) {
    modalLocationSelect.value = selectedLocation;
  } else {
    modalLocationSelect.value = "";
  }
}

function syncModalLocationInfo(useInitialQty = true) {
  if (!activeModalTarget || !activeModalTarget.location) {
    modalLocation.textContent = "-";
    modalCurrentQty.textContent = "-";
    previewNewQty.textContent = "-";
    qtyAmountInput.value = "";
    qtyAmountInput.disabled = true;
    saveStockBtn.disabled = true;
    return;
  }

  const found = findStockEntry(activeModalTarget.componentId, activeModalTarget.location);
  if (!found) {
    modalLocation.textContent = "-";
    modalCurrentQty.textContent = "-";
    previewNewQty.textContent = "-";
    qtyAmountInput.value = "";
    qtyAmountInput.disabled = true;
    saveStockBtn.disabled = true;
    return;
  }

  qtyAmountInput.disabled = false;
  saveStockBtn.disabled = false;
  modalLocation.textContent = isLocationRevealedInModal ? found.stock.location : t("modal.hiddenLocation");

  const displayedQty =
    useInitialQty && typeof activeModalTarget.initialQty === "number"
      ? activeModalTarget.initialQty
      : Number(found.stock.qty || 0);

  modalCurrentQty.textContent = `${displayedQty} ${found.component.uom || "pcs"}`;
  updateModalPreview();
}

function openUpdateModal(componentId) {
  if (!isApprovedUser()) {
    showToast(t("toast.approvedAccountRequired"));
    if (!currentUser) openLoginPanel("login");
    return;
  }

  if (!cachedComponents) return;
  const component = cachedComponents.find((c) => c.id === componentId);
  const stocks = component?.stocks || [];
  if (!component || stocks.length === 0) {
    showToast(t("toast.locationUnavailable"));
    return;
  }

  isLocationRevealedInModal = false;

  activeModalTarget = {
    componentId,
    location: "",
    initialQty: null
  };
  rebuildModalLocationOptions(component, "");

  modalSubtitle.textContent = `${component.partNumber} — ${component.description}`;
  syncModalLocationInfo(true);

  document.querySelector('input[name="adjustMode"][value="out"]').checked = true;
  qtyAmountInput.value = "";
  syncAdminSetModeState();

  updateModal.classList.remove("hidden");
  modalLocationSelect.focus();
}

function closeUpdateModal() {
  updateModal.classList.add("hidden");
  isLocationRevealedInModal = false;
  activeModalTarget = null;
  qtyAmountInput.value = "";
  previewNewQty.textContent = "-";
}

function getSelectedMode() {
  const checked = document.querySelector('input[name="adjustMode"]:checked');
  if (!checked) return "out";
  if (checked.value === "set" && !canUseSetMode()) return "out";
  return checked.value;
}

function calculateNextQty(currentQty, mode, amount) {
  const val = Number(amount);
  if (Number.isNaN(val) || val < 0) return currentQty;
  if (mode === "in") return currentQty + val;
  if (mode === "out") return Math.max(0, currentQty - val);
  return val;
}

function updateModalPreview() {
  if (!activeModalTarget || !activeModalTarget.location) {
    previewNewQty.textContent = "-";
    return;
  }
  const found = findStockEntry(activeModalTarget.componentId, activeModalTarget.location);
  if (!found) {
    previewNewQty.textContent = "-";
    return;
  }

  const baseQty =
    typeof activeModalTarget.initialQty === "number"
      ? activeModalTarget.initialQty
      : Number(found.stock.qty || 0);

  const amount = qtyAmountInput.value === "" ? 0 : Number(qtyAmountInput.value);
  const mode = getSelectedMode();
  const nextQty = calculateNextQty(baseQty, mode, amount);

  previewNewQty.textContent = `${nextQty} ${found.component.uom || "pcs"}`;
}

// --- Modal Kelola User (Khusus Admin) ---

function renderUsersModalList() {
  if (!cachedUsers.length) {
    usersListContainer.innerHTML = `<p class="admin-hint">${escapeHtml(t("users.empty"))}</p>`;
    return;
  }

  usersListContainer.innerHTML = cachedUsers
    .map((u) => {
      const isSelf = currentUser && u.uid === currentUser.uid;
      return `
        <div class="user-row" data-uid="${escapeHtml(u.uid)}">
          <div class="user-row-info">
            <span class="user-row-name">${escapeHtml(u.name || "-")} ${isSelf ? escapeHtml(t("users.you")) : ""}</span>
            <span class="user-row-email">${escapeHtml(u.email || "-")}</span>
          </div>
          <div class="user-row-controls">
            <select data-field="role" ${isSelf ? "disabled" : ""} aria-label="${escapeHtml(t("users.roleAria"))}">
              <option value="staff" ${u.role === "staff" ? "selected" : ""}>${escapeHtml(t("users.roleStaff"))}</option>
              <option value="admin" ${u.role === "admin" ? "selected" : ""}>${escapeHtml(t("users.roleAdmin"))}</option>
            </select>
            <select data-field="status" ${isSelf ? "disabled" : ""} aria-label="${escapeHtml(t("users.statusAria"))}">
              <option value="pending" ${u.status === "pending" ? "selected" : ""}>${escapeHtml(t("users.statusPending"))}</option>
              <option value="approved" ${u.status === "approved" ? "selected" : ""}>${escapeHtml(t("users.statusApproved"))}</option>
              <option value="rejected" ${u.status === "rejected" ? "selected" : ""}>${escapeHtml(t("users.statusRejected"))}</option>
            </select>
          </div>
        </div>
      `;
    })
    .join("");
}

function openUsersModal() {
  if (!isAdminAccount()) return;
  closeAdminMenu();
  subscribeAdminUsers();
  renderUsersModalList();
  usersModal.classList.remove("hidden");
}

function closeUsersModal() {
  usersModal.classList.add("hidden");
}

// --- Dropdown Menu Admin (Header) ---

function closeAdminMenu() {
  adminMenuDropdown.classList.add("hidden");
  adminMenuToggleBtn.setAttribute("aria-expanded", "false");
}

function toggleAdminMenu() {
  if (!isAdminAccount()) return;
  const willOpen = adminMenuDropdown.classList.contains("hidden");
  adminMenuDropdown.classList.toggle("hidden", !willOpen);
  adminMenuToggleBtn.setAttribute("aria-expanded", String(willOpen));
}

// --- Modal Export & Import CSV (Khusus Admin) ---

function getCsvImportMode() {
  const checked = document.querySelector('input[name="csvImportMode"]:checked');
  return checked?.value === "replace" ? "replace" : "merge";
}

function resetCsvImportState() {
  csvImportState = null;
  csvFileInput.value = "";
  csvReplaceCheckbox.checked = false;
  csvReplaceInput.value = "";
  csvImportError.textContent = "";
  csvImportError.classList.add("hidden");
  csvDiffBox.classList.add("hidden");
  csvSkippedWarning.textContent = "";
  csvSkippedWarning.classList.add("hidden");
  syncCsvModalUI();
}

function syncCsvModalUI() {
  const mode = getCsvImportMode();
  const isReplace = mode === "replace";
  csvModeDesc.textContent = isReplace ? t("csv.modeReplaceDesc") : t("csv.modeMergeDesc");

  const hasValidImport = Boolean(csvImportState && csvImportState.importedMap.size > 0);
  csvDiffBox.classList.toggle("hidden", !hasValidImport);

  if (hasValidImport) {
    const { validRows, skippedRows, diff } = csvImportState;
    csvDiffRows.textContent = validRows;
    csvDiffUniqueSkus.textContent = diff.totalUniqueSkus;
    csvDiffCreate.textContent = diff.toCreate.length;
    csvDiffUpdate.textContent = diff.toUpdate.length;
    csvDiffDelete.textContent = isReplace ? diff.toDelete.length : 0;
    csvDiffDeleteStat.classList.toggle("hidden", !isReplace);

    if (skippedRows > 0) {
      csvSkippedWarning.textContent = t("csv.diffSkippedWarning", { count: skippedRows });
      csvSkippedWarning.classList.remove("hidden");
    } else {
      csvSkippedWarning.textContent = "";
      csvSkippedWarning.classList.add("hidden");
    }
  }

  csvReplaceGuard.classList.toggle("hidden", !isReplace);
  if (isReplace) {
    const deleteCount = hasValidImport ? csvImportState.diff.toDelete.length : 0;
    csvReplaceWarningText.innerHTML = t("csv.replaceWarning", { count: deleteCount });
  }

  const replaceConfirmed =
    !isReplace ||
    (csvReplaceCheckbox.checked && csvReplaceInput.value.trim().toUpperCase() === "REPLACE");

  csvRunImportBtn.disabled = isCsvBusy || !hasValidImport || !replaceConfirmed;
  if (!isCsvBusy) {
    csvRunImportBtn.textContent = t("csv.runImportBtn");
  }
}

function openCsvModal() {
  if (!isAdminAccount()) {
    showToast(t("toast.adminRequired"));
    return;
  }
  closeAdminMenu();
  resetCsvImportState();
  document.querySelector('input[name="csvImportMode"][value="merge"]').checked = true;
  syncCsvModalUI();
  csvModal.classList.remove("hidden");
}

function closeCsvModal() {
  if (isCsvBusy) return;
  csvModal.classList.add("hidden");
}

function openCsvResultModal({ isSuccess, title, message }) {
  csvResultHeader.classList.toggle("is-success", isSuccess);
  csvResultHeader.classList.toggle("is-error", !isSuccess);
  csvResultTitle.textContent = title;
  csvResultMessage.textContent = message;
  csvResultModal.classList.remove("hidden");
  csvResultOkBtn.focus();
}

function closeCsvResultAndParent() {
  csvResultModal.classList.add("hidden");
  csvModal.classList.add("hidden");
  resetCsvImportState();
}

async function handleExportCsv(triggerBtn) {
  if (!isAdminAccount()) {
    showToast(t("toast.adminRequired"));
    return;
  }

  const originalText = triggerBtn.textContent;
  triggerBtn.disabled = true;
  triggerBtn.textContent = t("csv.exporting");

  try {
    const allItems = await loadAllComponents(true);
    const csvText = generateComponentsCsv(allItems);
    const filename = getExportFilename();
    downloadCsvFile(csvText, filename);
    openCsvResultModal({
      isSuccess: true,
      title: t("csv.resultExportSuccessTitle"),
      message: t("toast.csvExportSuccess", { count: allItems.length, filename })
    });
  } catch (err) {
    console.error("CSV export error:", err);
    openCsvResultModal({
      isSuccess: false,
      title: t("csv.resultExportErrorTitle"),
      message: t("toast.csvExportFailed")
    });
  } finally {
    triggerBtn.disabled = false;
    triggerBtn.textContent = originalText;
  }
}

async function handleCsvFileSelected(file) {
  csvImportState = null;
  csvImportError.textContent = "";
  csvImportError.classList.add("hidden");
  csvReplaceCheckbox.checked = false;
  csvReplaceInput.value = "";

  if (!file) {
    syncCsvModalUI();
    return;
  }

  try {
    const text = await file.text();
    const { records } = parseCsvText(text);
    const { importedMap, validRows, skippedRows } = groupRowsToComponents(records);

    if (importedMap.size === 0) {
      csvImportError.textContent = t("csv.noValidRows");
      csvImportError.classList.remove("hidden");
      syncCsvModalUI();
      return;
    }

    const existingItems = await loadAllComponents(true);
    const diff = computeImportDiff(existingItems, importedMap);
    csvImportState = { importedMap, validRows, skippedRows, diff };
  } catch (err) {
    console.error("CSV parse error:", err);
    csvImportError.textContent = t("toast.csvParseFailed");
    csvImportError.classList.remove("hidden");
  }

  syncCsvModalUI();
}

async function handleRunCsvImport() {
  if (!isAdminAccount()) {
    showToast(t("toast.adminRequired"));
    return;
  }
  if (!csvImportState || csvImportState.importedMap.size === 0) return;

  const mode = getCsvImportMode();
  const isReplace = mode === "replace";
  if (
    isReplace &&
    !(csvReplaceCheckbox.checked && csvReplaceInput.value.trim().toUpperCase() === "REPLACE")
  ) {
    return;
  }

  const { importedMap, diff } = csvImportState;
  const ops = [];

  for (const [docId, data] of importedMap.entries()) {
    ops.push({ type: "set", docId, data, merge: !isReplace });
  }
  if (isReplace) {
    for (const delItem of diff.toDelete) {
      ops.push({ type: "delete", docId: delItem.id });
    }
  }

  const totalBatches = Math.max(1, Math.ceil(ops.length / MAX_BATCH_OPS));
  isCsvBusy = true;
  csvExportBtn.disabled = true;
  csvQuickBackupBtn.disabled = true;
  csvFileInput.disabled = true;
  csvModeRadios.forEach((r) => (r.disabled = true));
  csvRunImportBtn.disabled = true;

  try {
    for (let i = 0; i < totalBatches; i++) {
      csvRunImportBtn.textContent = t("csv.importingProgress", {
        current: i + 1,
        total: totalBatches
      });
      const slice = ops.slice(i * MAX_BATCH_OPS, (i + 1) * MAX_BATCH_OPS);
      const batch = writeBatch(db);
      for (const op of slice) {
        const ref = doc(db, "components", op.docId);
        if (op.type === "set") {
          batch.set(ref, op.data, op.merge ? { merge: true } : undefined);
        } else {
          batch.delete(ref);
        }
      }
      await batch.commit();
    }

    await loadAllComponents(true);
    await renderResults();

    const created = diff.toCreate.length;
    const updated = diff.toUpdate.length;
    const deleted = isReplace ? diff.toDelete.length : 0;

    openCsvResultModal({
      isSuccess: true,
      title: t("csv.resultImportSuccessTitle"),
      message: isReplace
        ? t("toast.csvImportReplaceSuccess", { created, updated, deleted })
        : t("toast.csvImportMergeSuccess", { created, updated })
    });
  } catch (err) {
    console.error("CSV import error:", err);
    openCsvResultModal({
      isSuccess: false,
      title: t("csv.resultImportErrorTitle"),
      message: t("toast.csvImportFailed", { error: err.message || "Firestore error" })
    });
  } finally {
    isCsvBusy = false;
    csvExportBtn.disabled = false;
    csvQuickBackupBtn.disabled = false;
    csvFileInput.disabled = false;
    csvModeRadios.forEach((r) => (r.disabled = false));
    syncCsvModalUI();
  }
}

// --- Modal Create New Item (Khusus Admin) ---

function createAddLocationRow(location = "", qty = 0) {
  const row = document.createElement("div");
  row.className = "add-location-row";
  row.innerHTML = `
    <input type="text" class="add-loc-input" placeholder="${escapeHtml(t("addItem.locationPlaceholder"))}" value="${escapeHtml(location)}" autocomplete="off" />
    <input type="number" class="add-qty-input" min="0" placeholder="${escapeHtml(t("addItem.qtyPlaceholder"))}" value="${escapeHtml(String(qty))}" />
    <button type="button" class="add-location-remove" aria-label="${escapeHtml(t("addItem.removeLocationAria"))}">&times;</button>
  `;
  return row;
}

function syncAddLocationRowLabels() {
  const rows = addLocationsList.querySelectorAll(".add-location-row");
  rows.forEach((row) => {
    const locInput = row.querySelector(".add-loc-input");
    const qtyInput = row.querySelector(".add-qty-input");
    const removeBtn = row.querySelector(".add-location-remove");
    if (locInput) locInput.setAttribute("placeholder", t("addItem.locationPlaceholder"));
    if (qtyInput) qtyInput.setAttribute("placeholder", t("addItem.qtyPlaceholder"));
    if (removeBtn) {
      removeBtn.setAttribute("aria-label", t("addItem.removeLocationAria"));
      removeBtn.disabled = rows.length <= 1;
    }
  });
}

function renderAddExistingLocations(item) {
  if (!item) {
    addExistingLocsList.innerHTML = "";
    return;
  }
  const stocks = item.stocks || [];
  const uom = item.uom || "pcs";
  const labelHtml = `<span>${escapeHtml(t("addItem.confirmExistingLocs"))}</span>`;
  if (stocks.length === 0) {
    addExistingLocsList.innerHTML = `${labelHtml}<span class="add-existing-loc-badge">-</span>`;
    return;
  }
  const badgesHtml = stocks
    .map(
      (s) =>
        `<span class="add-existing-loc-badge">${escapeHtml(s.location)} (${Number(s.qty || 0)} ${escapeHtml(uom)})</span>`
    )
    .join("");
  addExistingLocsList.innerHTML = labelHtml + badgesHtml;
}

function setAddMetadataReadOnly(isReadOnly) {
  addEngPartNumber.readOnly = isReadOnly;
  addDescription.readOnly = isReadOnly;
  addUom.readOnly = isReadOnly;
  addMinStock.readOnly = isReadOnly;
}

function syncAddItemAutoFill() {
  const rawPn = addPartNumber.value.trim();
  const docId = rawPn ? buildSafeDocId(rawPn) : "";
  const match =
    docId && cachedComponents
      ? cachedComponents.find((c) => c.id === docId) || null
      : null;

  if (match) {
    matchedExistingItem = match;
    addEngPartNumber.value = match.engPartNumber || "";
    addDescription.value = match.description || "";
    addUom.value = match.uom || "pcs";
    addMinStock.value = String(Number(match.minStock || 0));
    setAddMetadataReadOnly(true);
    addExistingItemHint.classList.remove("hidden");
    renderAddExistingLocations(match);
    if (!isAddItemBusy) {
      saveAddItemBtn.textContent = t("addItem.confirmAddLocBtn");
    }
    return;
  }

  if (matchedExistingItem) {
    addEngPartNumber.value = "";
    addDescription.value = "";
    addUom.value = "pcs";
    addMinStock.value = "0";
    matchedExistingItem = null;
  }

  setAddMetadataReadOnly(false);
  addExistingItemHint.classList.add("hidden");
  addExistingLocsList.innerHTML = "";
  if (!isAddItemBusy) {
    saveAddItemBtn.textContent = t("addItem.saveBtn");
  }
}

function resetAddItemForm() {
  addItemForm.reset();
  matchedExistingItem = null;
  addUom.value = "pcs";
  addMinStock.value = "0";
  setAddMetadataReadOnly(false);
  addExistingItemHint.classList.add("hidden");
  addExistingLocsList.innerHTML = "";
  saveAddItemBtn.textContent = t("addItem.saveBtn");
  addItemError.textContent = "";
  addItemError.classList.add("hidden");
  addLocationsList.innerHTML = "";
  addLocationsList.appendChild(createAddLocationRow("", 0));
  syncAddLocationRowLabels();
}

function openAddItemModal() {
  if (!isAdminAccount()) {
    showToast(t("toast.adminRequired"));
    return;
  }
  closeAdminMenu();
  resetAddItemForm();
  addItemModal.classList.remove("hidden");
  addPartNumber.focus();
  if (!cachedComponents) {
    loadAllComponents()
      .then(() => {
        if (!addItemModal.classList.contains("hidden")) syncAddItemAutoFill();
      })
      .catch(() => {});
  }
}

function closeAddItemModal() {
  if (isAddItemBusy) return;
  addItemModal.classList.add("hidden");
}

function collectAddItemStocks() {
  const rows = [...addLocationsList.querySelectorAll(".add-location-row")];
  const merged = new Map();

  for (const row of rows) {
    const loc = row.querySelector(".add-loc-input")?.value.trim() || "";
    const rawQty = row.querySelector(".add-qty-input")?.value ?? "0";
    if (!loc) continue;
    const qty = Math.max(0, Number.parseInt(rawQty, 10) || 0);
    merged.set(loc, (merged.get(loc) || 0) + qty);
  }

  return [...merged.entries()].map(([location, qty]) => ({ location, qty }));
}

function renderAddLocationConfirmContent() {
  if (!pendingAddLocation) return;
  const { partNumber, existingData, newLocations, skippedLocations } = pendingAddLocation;
  const uom = existingData.uom || "pcs";
  const existingLocsText = (existingData.stocks || [])
    .map((s) => `${s.location} (${Number(s.qty || 0)} ${uom})`)
    .join(", ") || "-";
  const newLocsText = newLocations
    .map((s) => `${s.location} (${Number(s.qty || 0)} ${uom})`)
    .join(", ");

  addLocConfirmMessage.textContent = t("addItem.confirmAddLocMessage", {
    pn: partNumber,
    desc: existingData.description || "-"
  });

  const detailLines = [
    `<div>${escapeHtml(t("addItem.confirmExistingLocs"))} <strong>${escapeHtml(existingLocsText)}</strong></div>`,
    `<div>${escapeHtml(t("addItem.confirmNewLocs"))} <strong>${escapeHtml(newLocsText)}</strong></div>`
  ];
  if (skippedLocations.length > 0) {
    detailLines.push(
      `<div>${escapeHtml(t("addItem.confirmSkippedLocs"))} <strong>${escapeHtml(skippedLocations.join(", "))}</strong></div>`
    );
  }
  addLocConfirmDetails.innerHTML = detailLines.join("");
}

function openAddLocationConfirmModal(data) {
  pendingAddLocation = data;
  renderAddLocationConfirmContent();
  addLocationConfirmModal.classList.remove("hidden");
  addLocConfirmBtn.focus();
}

function closeAddLocationConfirmModal() {
  if (isAddItemBusy) return;
  addLocationConfirmModal.classList.add("hidden");
  pendingAddLocation = null;
}

// --- Modal Edit Item (Khusus Admin) ---

function syncEditLocationRowLabels() {
  const rows = editLocationsList.querySelectorAll(".add-location-row");
  rows.forEach((row) => {
    const locInput = row.querySelector(".add-loc-input");
    const qtyInput = row.querySelector(".add-qty-input");
    const removeBtn = row.querySelector(".add-location-remove");
    if (locInput) locInput.setAttribute("placeholder", t("addItem.locationPlaceholder"));
    if (qtyInput) qtyInput.setAttribute("placeholder", t("addItem.qtyPlaceholder"));
    if (removeBtn) {
      removeBtn.setAttribute("aria-label", t("addItem.removeLocationAria"));
      removeBtn.disabled = rows.length <= 1;
    }
  });
}

function renderEditItemList() {
  const allItems = cachedComponents || [];
  if (allItems.length === 0) {
    editSearchMeta.classList.add("hidden");
    editItemList.innerHTML = `<p class="admin-hint">${escapeHtml(t("deleteItem.empty"))}</p>`;
    return;
  }

  const queryText = editSearchInput.value.trim();
  const filtered = (
    queryText ? allItems.filter((item) => matchesSearch(item, queryText)) : allItems
  ).sort((a, b) => String(a.partNumber || "").localeCompare(String(b.partNumber || "")));

  if (filtered.length === 0) {
    editSearchMeta.classList.add("hidden");
    editItemList.innerHTML = `<p class="admin-hint">${escapeHtml(t("deleteItem.noMatch"))}</p>`;
    return;
  }

  const visible = filtered.slice(0, MAX_DELETE_LIST_ITEMS);
  if (filtered.length > MAX_DELETE_LIST_ITEMS) {
    editSearchMeta.textContent = t("deleteItem.showingLimit", {
      shown: visible.length,
      total: filtered.length
    });
    editSearchMeta.classList.remove("hidden");
  } else {
    editSearchMeta.classList.add("hidden");
  }

  editItemList.innerHTML = visible
    .map((item) => {
      const totalQty = getTotalQty(item);
      const uom = item.uom || "pcs";
      const locCount = (item.stocks || []).length;
      return `
        <button type="button" class="delete-item-row" data-id="${escapeHtml(item.id)}">
          <div class="delete-item-main">
            <div class="delete-item-top">
              <span class="delete-item-pn">${escapeHtml(item.partNumber || "-")}</span>
              <span class="delete-item-epn">EPN: ${escapeHtml(item.engPartNumber || "-")}</span>
            </div>
            <p class="delete-item-desc">${escapeHtml(item.description || "-")}</p>
          </div>
          <div class="delete-item-meta">
            <div>${escapeHtml(t("deleteItem.totalStock", { qty: totalQty, uom }))}</div>
            <div>${escapeHtml(t("deleteItem.locationsCount", { count: locCount }))}</div>
          </div>
        </button>
      `;
    })
    .join("");
}

function showEditSearchStep() {
  selectedEditItem = null;
  editItemError.textContent = "";
  editItemError.classList.add("hidden");
  editSearchStep.classList.remove("hidden");
  editItemForm.classList.add("hidden");
  renderEditItemList();
  editSearchInput.focus();
}

function selectItemForEdit(item) {
  selectedEditItem = item;
  editSelectedLabel.textContent = item.partNumber || item.id;
  editPartNumber.value = item.partNumber || "";
  editEngPartNumber.value = item.engPartNumber || "";
  editDescription.value = item.description || "";
  editUom.value = item.uom || "pcs";
  editMinStock.value = String(Math.max(0, Number(item.minStock || 0)));
  editItemError.textContent = "";
  editItemError.classList.add("hidden");

  editLocationsList.innerHTML = "";
  const stocks = Array.isArray(item.stocks) && item.stocks.length > 0
    ? item.stocks
    : [{ location: "", qty: 0 }];
  stocks.forEach((s) => {
    editLocationsList.appendChild(
      createAddLocationRow(s.location || "", Math.max(0, Number(s.qty || 0)))
    );
  });
  syncEditLocationRowLabels();

  editSearchStep.classList.add("hidden");
  editItemForm.classList.remove("hidden");
  editDescription.focus();
}

async function openEditItemModal() {
  if (!isAdminAccount()) {
    showToast(t("toast.adminRequired"));
    return;
  }
  closeAdminMenu();
  editSearchInput.value = "";
  showEditSearchStep();
  editItemModal.classList.remove("hidden");

  try {
    await loadAllComponents();
  } catch (err) {
    console.error("Failed to load components for edit modal:", err);
  }
  renderEditItemList();
  editSearchInput.focus();
}

function closeEditItemModal() {
  if (isEditItemBusy) return;
  editItemModal.classList.add("hidden");
  selectedEditItem = null;
}

// --- Modal Delete Item (Khusus Admin) ---

function renderDeleteLocationsList() {
  if (!selectedDeleteItem) {
    deleteLocationsWrap.classList.add("hidden");
    deleteLocationsList.innerHTML = "";
    return;
  }

  const stocks = selectedDeleteItem.stocks || [];
  const uom = selectedDeleteItem.uom || "pcs";
  if (stocks.length <= 1) {
    deleteLocationsWrap.classList.add("hidden");
    deleteLocationsList.innerHTML = "";
    return;
  }

  deleteLocationsWrap.classList.remove("hidden");
  const allSelected = stocks.every((s) => selectedDeleteLocations.has(s.location));
  deleteSelectAllLocsBtn.textContent = allSelected
    ? t("deleteItem.unselectAllLocs")
    : t("deleteItem.selectAllLocs");

  deleteLocationsList.innerHTML = stocks
    .map((s) => {
      const checked = selectedDeleteLocations.has(s.location) ? "checked" : "";
      return `
        <label class="delete-location-check">
          <input type="checkbox" class="delete-loc-checkbox" value="${escapeHtml(s.location)}" ${checked} />
          <span>${escapeHtml(s.location)} (${Number(s.qty || 0)} ${escapeHtml(uom)})</span>
        </label>
      `;
    })
    .join("");
}

function syncDeleteConfirmUI() {
  const hasSelection = Boolean(selectedDeleteItem);
  deleteConfirmBox.classList.toggle("hidden", !hasSelection);

  if (hasSelection) {
    const stocks = selectedDeleteItem.stocks || [];
    const totalLocations = stocks.length;
    const selectedList = stocks
      .map((s) => s.location)
      .filter((loc) => selectedDeleteLocations.has(loc));
    const isFullDelete =
      totalLocations <= 1 || selectedList.length === totalLocations;

    const totalQty = getTotalQty(selectedDeleteItem);
    const uom = selectedDeleteItem.uom || "pcs";

    if (isFullDelete) {
      deleteConfirmWarning.innerHTML = t("deleteItem.confirmWarning", {
        pn: escapeHtml(selectedDeleteItem.partNumber || "-"),
        desc: escapeHtml(selectedDeleteItem.description || "-"),
        stock: escapeHtml(t("deleteItem.totalStock", { qty: totalQty, uom })),
        locations: escapeHtml(t("deleteItem.locationsCount", { count: totalLocations }))
      });
    } else if (selectedList.length > 0) {
      deleteConfirmWarning.innerHTML = t("deleteItem.confirmPartialWarning", {
        pn: escapeHtml(selectedDeleteItem.partNumber || "-"),
        locations: escapeHtml(selectedList.join(", "))
      });
    } else {
      deleteConfirmWarning.textContent = t("deleteItem.selectLocationsLabel");
    }

    const canProceed =
      (totalLocations === 0 || selectedList.length > 0) &&
      deleteConfirmCheckbox.checked;

    confirmDeleteItemBtn.disabled = isDeleteBusy || !canProceed;
    if (!isDeleteBusy) {
      confirmDeleteItemBtn.textContent = isFullDelete
        ? t("deleteItem.deleteBtn")
        : t("deleteItem.deleteLocationsBtn");
    }
    return;
  }

  confirmDeleteItemBtn.disabled = true;
  if (!isDeleteBusy) {
    confirmDeleteItemBtn.textContent = t("deleteItem.deleteBtn");
  }
}

function renderDeleteItemList() {
  const allItems = cachedComponents || [];
  if (allItems.length === 0) {
    deleteSearchMeta.classList.add("hidden");
    deleteItemList.innerHTML = `<p class="admin-hint">${escapeHtml(t("deleteItem.empty"))}</p>`;
    return;
  }

  const queryText = deleteSearchInput.value.trim();
  const filtered = (
    queryText ? allItems.filter((item) => matchesSearch(item, queryText)) : allItems
  ).sort((a, b) => String(a.partNumber || "").localeCompare(String(b.partNumber || "")));

  if (filtered.length === 0) {
    deleteSearchMeta.classList.add("hidden");
    deleteItemList.innerHTML = `<p class="admin-hint">${escapeHtml(t("deleteItem.noMatch"))}</p>`;
    return;
  }

  const visible = filtered.slice(0, MAX_DELETE_LIST_ITEMS);
  if (filtered.length > MAX_DELETE_LIST_ITEMS) {
    deleteSearchMeta.textContent = t("deleteItem.showingLimit", {
      shown: visible.length,
      total: filtered.length
    });
    deleteSearchMeta.classList.remove("hidden");
  } else {
    deleteSearchMeta.classList.add("hidden");
  }

  deleteItemList.innerHTML = visible
    .map((item) => {
      const isSelected = selectedDeleteItem && selectedDeleteItem.id === item.id;
      const totalQty = getTotalQty(item);
      const uom = item.uom || "pcs";
      const locCount = (item.stocks || []).length;
      return `
        <button type="button" class="delete-item-row ${isSelected ? "is-selected" : ""}" data-id="${escapeHtml(item.id)}">
          <div class="delete-item-main">
            <div class="delete-item-top">
              <span class="delete-item-pn">${escapeHtml(item.partNumber || "-")}</span>
              <span class="delete-item-epn">EPN: ${escapeHtml(item.engPartNumber || "-")}</span>
            </div>
            <p class="delete-item-desc">${escapeHtml(item.description || "-")}</p>
          </div>
          <div class="delete-item-meta">
            <div>${escapeHtml(t("deleteItem.totalStock", { qty: totalQty, uom }))}</div>
            <div>${escapeHtml(t("deleteItem.locationsCount", { count: locCount }))}</div>
          </div>
        </button>
      `;
    })
    .join("");
}

async function openDeleteItemModal() {
  if (!isAdminAccount()) {
    showToast(t("toast.adminRequired"));
    return;
  }
  closeAdminMenu();
  selectedDeleteItem = null;
  selectedDeleteLocations = new Set();
  deleteSearchInput.value = "";
  deleteConfirmCheckbox.checked = false;
  renderDeleteLocationsList();
  syncDeleteConfirmUI();
  deleteItemModal.classList.remove("hidden");

  try {
    await loadAllComponents();
  } catch (err) {
    console.error("Failed to load components for delete modal:", err);
  }
  renderDeleteItemList();
  deleteSearchInput.focus();
}

function closeDeleteItemModal() {
  if (isDeleteBusy) return;
  deleteItemModal.classList.add("hidden");
  selectedDeleteItem = null;
  selectedDeleteLocations = new Set();
  deleteConfirmCheckbox.checked = false;
}

// --- Event Listeners ---

openLoginBtn.addEventListener("click", () => openLoginPanel("login"));
closeLoginBtn.addEventListener("click", closeLoginPanel);
cancelLoginBtn.addEventListener("click", closeLoginPanel);
cancelRegisterBtn.addEventListener("click", closeLoginPanel);

tabLoginBtn.addEventListener("click", () => switchAuthTab("login"));
tabRegisterBtn.addEventListener("click", () => switchAuthTab("register"));

openForgotPasswordBtn.addEventListener("click", openForgotPasswordModal);
closeForgotModalBtn.addEventListener("click", closeForgotPasswordModal);
cancelForgotModalBtn.addEventListener("click", closeForgotPasswordModal);
forgotPasswordModal.addEventListener("click", (e) => {
  if (e.target === forgotPasswordModal) closeForgotPasswordModal();
});

forgotPasswordForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  forgotPasswordError.textContent = "";
  forgotPasswordError.classList.add("hidden");
  forgotPasswordSuccess.textContent = "";
  forgotPasswordSuccess.classList.add("hidden");

  const email = forgotEmailInput.value.trim();
  if (!email) return;

  sendResetEmailBtn.disabled = true;
  sendResetEmailBtn.textContent = t("forgot.sending");

  try {
    await sendPasswordResetEmail(auth, email);
    forgotPasswordSuccess.textContent = t("forgot.notice");
    forgotPasswordSuccess.classList.remove("hidden");
  } catch (err) {
    console.error("Reset password error:", err);
    if (err.code === "auth/invalid-email") {
      forgotPasswordError.textContent = t("auth.error.invalidEmail");
    } else if (err.code === "auth/too-many-requests") {
      forgotPasswordError.textContent = t("auth.error.tooManyRequests");
    } else if (err.code === "auth/network-request-failed") {
      forgotPasswordError.textContent = t("auth.error.networkFailed");
    } else {
      forgotPasswordSuccess.textContent = t("forgot.notice");
      forgotPasswordSuccess.classList.remove("hidden");
    }
  } finally {
    sendResetEmailBtn.disabled = false;
    sendResetEmailBtn.textContent = t("forgot.sendBtn");
  }
});

togglePasswordButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    const input = document.getElementById(btn.dataset.target);
    if (!input) return;
    const willShow = input.type === "password";
    setPasswordVisibility(btn, willShow);
    input.focus();
  });
});

adminPendingBanner.addEventListener("click", (e) => {
  if (e.target.closest('button[data-action="open-users-modal"]')) {
    openUsersModal();
  }
});

loginForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  loginError.classList.add("hidden");

  loginSubmitBtn.disabled = true;
  loginSubmitBtn.textContent = t("auth.signingIn");

  try {
    const cred = await signInWithEmailAndPassword(auth, loginEmail.value.trim(), loginPassword.value);
    closeLoginPanel();
    showToast(t("toast.loginSuccess", { email: cred.user.email }));
  } catch (err) {
    console.error("Login error:", err);
    loginError.textContent = formatAuthError(err.code);
    loginError.classList.remove("hidden");
  } finally {
    loginSubmitBtn.disabled = false;
    loginSubmitBtn.textContent = t("auth.signInBtn");
  }
});

registerForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  registerError.classList.add("hidden");

  const name = registerName.value.trim();
  const email = registerEmail.value.trim();
  const password = registerPassword.value;
  const confirmPassword = registerPasswordConfirm.value;

  if (password !== confirmPassword) {
    registerError.textContent = t("auth.passwordMismatch");
    registerError.classList.remove("hidden");
    registerPasswordConfirm.focus();
    return;
  }

  registerSubmitBtn.disabled = true;
  registerSubmitBtn.textContent = t("auth.registering");
  isRegistering = true;

  try {
    const cred = await createUserWithEmailAndPassword(auth, email, password);
    currentUser = cred.user;
    currentUserProfile = await ensureUserProfile(cred.user, name);
    closeLoginPanel();
    syncAuthUI();
    showToast(t("toast.registerSuccess"));

    notifyAdminNewRegistration({
      uid: cred.user.uid,
      name: currentUserProfile.name || name,
      email: currentUserProfile.email || email
    });

    await refreshTransactionLogs();
  } catch (err) {
    console.error("Register error:", err);
    registerError.textContent = formatAuthError(err.code);
    registerError.classList.remove("hidden");
  } finally {
    isRegistering = false;
    registerSubmitBtn.disabled = false;
    registerSubmitBtn.textContent = t("auth.registerBtn");
  }
});

logoutBtn.addEventListener("click", async () => {
  try {
    await signOut(auth);
    showToast(t("toast.logoutSuccess"));
  } catch (err) {
    console.error("Logout error:", err);
    showToast(t("toast.logoutFailed"));
  }
});

onAuthStateChanged(auth, async (user) => {
  currentUser = user || null;

  if (isRegistering) return;

  if (currentUser) {
    try {
      currentUserProfile = await ensureUserProfile(currentUser);
    } catch (err) {
      console.error("Gagal memuat profil user:", err);
      currentUserProfile = {
        uid: currentUser.uid,
        email: currentUser.email,
        role: "staff",
        status: "pending"
      };
    }
  } else {
    currentUserProfile = null;
  }

  syncAuthUI();
  await refreshTransactionLogs();
});

openLogsBtn.addEventListener("click", openLogsModal);
closeLogsModalBtn.addEventListener("click", closeLogsModal);
logsModal.addEventListener("click", (e) => {
  if (e.target === logsModal) closeLogsModal();
});

adminModeToggle.addEventListener("change", (e) => {
  if (!isAdminAccount()) {
    e.target.checked = false;
    isAdminModeActive = false;
    return;
  }
  isAdminModeActive = e.target.checked;
  syncAdminSetModeState();
  showToast(isAdminModeActive ? t("toast.adminModeOn") : t("toast.adminModeOff"));
});

adminMenuToggleBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  toggleAdminMenu();
});

document.addEventListener("click", (e) => {
  if (
    !adminMenuDropdown.classList.contains("hidden") &&
    !adminMenuWrap.contains(e.target)
  ) {
    closeAdminMenu();
  }
});

manageUsersBtn.addEventListener("click", openUsersModal);
closeUsersModalBtn.addEventListener("click", closeUsersModal);
usersModal.addEventListener("click", (e) => {
  if (e.target === usersModal) closeUsersModal();
});

openCsvModalBtn.addEventListener("click", openCsvModal);
closeCsvModalBtn.addEventListener("click", closeCsvModal);
cancelCsvModalBtn.addEventListener("click", closeCsvModal);
csvModal.addEventListener("click", (e) => {
  if (e.target === csvModal) closeCsvModal();
});
csvExportBtn.addEventListener("click", () => handleExportCsv(csvExportBtn));
csvQuickBackupBtn.addEventListener("click", () => handleExportCsv(csvQuickBackupBtn));
csvFileInput.addEventListener("change", (e) => handleCsvFileSelected(e.target.files?.[0] || null));
csvModeRadios.forEach((radio) => radio.addEventListener("change", syncCsvModalUI));
csvReplaceCheckbox.addEventListener("change", syncCsvModalUI);
csvReplaceInput.addEventListener("input", syncCsvModalUI);
csvRunImportBtn.addEventListener("click", handleRunCsvImport);
csvResultOkBtn.addEventListener("click", closeCsvResultAndParent);
csvResultModal.addEventListener("click", (e) => {
  if (e.target === csvResultModal) closeCsvResultAndParent();
});

openAddItemModalBtn.addEventListener("click", openAddItemModal);
closeAddItemModalBtn.addEventListener("click", closeAddItemModal);
cancelAddItemBtn.addEventListener("click", closeAddItemModal);
addItemModal.addEventListener("click", (e) => {
  if (e.target === addItemModal) closeAddItemModal();
});

addLocationRowBtn.addEventListener("click", () => {
  const newRow = createAddLocationRow("", 0);
  addLocationsList.appendChild(newRow);
  syncAddLocationRowLabels();
  newRow.querySelector(".add-loc-input")?.focus();
});

addLocationsList.addEventListener("click", (e) => {
  const removeBtn = e.target.closest(".add-location-remove");
  if (!removeBtn) return;
  const rows = addLocationsList.querySelectorAll(".add-location-row");
  if (rows.length <= 1) return;
  removeBtn.closest(".add-location-row")?.remove();
  syncAddLocationRowLabels();
});

addPartNumber.addEventListener("input", syncAddItemAutoFill);

addItemForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!isAdminAccount()) {
    showToast(t("toast.adminRequired"));
    return;
  }

  addItemError.textContent = "";
  addItemError.classList.add("hidden");

  const partNumber = addPartNumber.value.trim();
  const engPartNumber = addEngPartNumber.value.trim();
  const description = addDescription.value.trim();
  const uom = addUom.value.trim() || "pcs";
  const minStock = Math.max(0, Number.parseInt(addMinStock.value || "0", 10) || 0);
  const stocks = collectAddItemStocks();

  if (!partNumber) {
    addItemError.textContent = t("addItem.errorRequiredFields");
    addItemError.classList.remove("hidden");
    addPartNumber.focus();
    return;
  }
  if (stocks.length === 0) {
    addItemError.textContent = t("addItem.errorLocationRequired");
    addItemError.classList.remove("hidden");
    return;
  }

  const docId = buildSafeDocId(partNumber);
  const docRef = doc(db, "components", docId);

  isAddItemBusy = true;
  saveAddItemBtn.disabled = true;
  saveAddItemBtn.textContent = t("addItem.saving");

  try {
    const existingSnap = await getDoc(docRef);
    if (existingSnap.exists()) {
      const existingData = existingSnap.data() || {};
      const existingLocSet = new Set(
        (existingData.stocks || []).map((s) => String(s.location || "").trim().toLowerCase())
      );
      const newLocations = [];
      const skippedLocations = [];

      for (const entry of stocks) {
        if (existingLocSet.has(entry.location.trim().toLowerCase())) {
          skippedLocations.push(entry.location);
        } else {
          newLocations.push(entry);
        }
      }

      if (newLocations.length === 0) {
        addItemError.textContent = t("addItem.errorDuplicateWithLocations", {
          pn: partNumber,
          locations: skippedLocations.join(", ")
        });
        addItemError.classList.remove("hidden");
        return;
      }

      openAddLocationConfirmModal({
        docId,
        partNumber,
        existingData,
        newLocations,
        skippedLocations
      });
      return;
    }

    if (!description) {
      addItemError.textContent = t("addItem.errorRequiredFields");
      addItemError.classList.remove("hidden");
      addDescription.focus();
      return;
    }

    await setDoc(docRef, {
      partNumber,
      engPartNumber,
      description,
      uom,
      minStock,
      stocks
    });

    await loadAllComponents(true);
    await renderResults();
    addItemModal.classList.add("hidden");
    showToast(t("toast.addItemSuccess", { pn: partNumber }));
  } catch (err) {
    console.error("Create item error:", err);
    addItemError.textContent = t("toast.addItemFailed", {
      error: err.message || "Firestore error"
    });
    addItemError.classList.remove("hidden");
  } finally {
    isAddItemBusy = false;
    saveAddItemBtn.disabled = false;
    saveAddItemBtn.textContent = matchedExistingItem
      ? t("addItem.confirmAddLocBtn")
      : t("addItem.saveBtn");
  }
});

addLocCancelBtn.addEventListener("click", closeAddLocationConfirmModal);
addLocationConfirmModal.addEventListener("click", (e) => {
  if (e.target === addLocationConfirmModal) closeAddLocationConfirmModal();
});

addLocConfirmBtn.addEventListener("click", async () => {
  if (!isAdminAccount() || !pendingAddLocation) return;

  const { docId, partNumber, newLocations } = pendingAddLocation;
  const docRef = doc(db, "components", docId);

  isAddItemBusy = true;
  addLocConfirmBtn.disabled = true;
  addLocConfirmBtn.textContent = t("addItem.confirmAddingBtn");

  try {
    const addedCount = await runTransaction(db, async (transaction) => {
      const snap = await transaction.get(docRef);
      if (!snap.exists()) throw new Error(t("toast.componentNotFound"));

      const currentStocks = [...(snap.data().stocks || [])];
      const existingLower = new Set(
        currentStocks.map((s) => String(s.location || "").trim().toLowerCase())
      );
      const actuallyNew = newLocations.filter(
        (entry) => !existingLower.has(entry.location.trim().toLowerCase())
      );

      if (actuallyNew.length > 0) {
        transaction.update(docRef, { stocks: [...currentStocks, ...actuallyNew] });
      }
      return actuallyNew.length;
    });

    await loadAllComponents(true);
    await renderResults();
    addLocationConfirmModal.classList.add("hidden");
    addItemModal.classList.add("hidden");
    pendingAddLocation = null;
    showToast(t("toast.addLocationSuccess", { count: addedCount, pn: partNumber }));
  } catch (err) {
    console.error("Add location error:", err);
    showToast(t("toast.addLocationFailed", { error: err.message || "Firestore error" }));
  } finally {
    isAddItemBusy = false;
    addLocConfirmBtn.disabled = false;
    addLocConfirmBtn.textContent = t("addItem.confirmAddLocBtn");
  }
});

openEditItemModalBtn.addEventListener("click", openEditItemModal);
closeEditItemModalBtn.addEventListener("click", closeEditItemModal);
cancelEditItemBtn.addEventListener("click", closeEditItemModal);
editItemModal.addEventListener("click", (e) => {
  if (e.target === editItemModal) closeEditItemModal();
});
editSearchInput.addEventListener("input", renderEditItemList);
editChangeItemBtn.addEventListener("click", showEditSearchStep);

editItemList.addEventListener("click", (e) => {
  const row = e.target.closest(".delete-item-row");
  if (!row || !cachedComponents) return;
  const target = cachedComponents.find((item) => item.id === row.dataset.id);
  if (!target) return;
  selectItemForEdit(target);
});

editAddLocationRowBtn.addEventListener("click", () => {
  const newRow = createAddLocationRow("", 0);
  editLocationsList.appendChild(newRow);
  syncEditLocationRowLabels();
  newRow.querySelector(".add-loc-input")?.focus();
});

editLocationsList.addEventListener("click", (e) => {
  const removeBtn = e.target.closest(".add-location-remove");
  if (!removeBtn) return;
  const rows = editLocationsList.querySelectorAll(".add-location-row");
  if (rows.length <= 1) return;
  removeBtn.closest(".add-location-row")?.remove();
  syncEditLocationRowLabels();
});

editItemForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!isAdminAccount()) {
    showToast(t("toast.adminRequired"));
    return;
  }
  if (!selectedEditItem) return;

  editItemError.textContent = "";
  editItemError.classList.add("hidden");

  const description = editDescription.value.trim();
  const engPartNumber = editEngPartNumber.value.trim();
  const uom = editUom.value.trim() || "pcs";
  const minStock = Math.max(0, Number.parseInt(editMinStock.value || "0", 10) || 0);

  if (!description) {
    editItemError.textContent = t("addItem.errorRequiredFields");
    editItemError.classList.remove("hidden");
    editDescription.focus();
    return;
  }

  const rows = [...editLocationsList.querySelectorAll(".add-location-row")];
  const seenLower = new Set();
  const stocks = [];

  for (const row of rows) {
    const loc = row.querySelector(".add-loc-input")?.value.trim() || "";
    const rawQty = row.querySelector(".add-qty-input")?.value ?? "0";
    if (!loc) continue;
    const key = loc.toLowerCase();
    if (seenLower.has(key)) {
      editItemError.textContent = t("editItem.errorDuplicateLocation", { location: loc });
      editItemError.classList.remove("hidden");
      row.querySelector(".add-loc-input")?.focus();
      return;
    }
    seenLower.add(key);
    const qty = Math.max(0, Number.parseInt(rawQty, 10) || 0);
    stocks.push({ location: loc, qty });
  }

  if (stocks.length === 0) {
    editItemError.textContent = t("editItem.errorLocationRequired");
    editItemError.classList.remove("hidden");
    return;
  }

  const targetId = selectedEditItem.id;
  const targetPn = selectedEditItem.partNumber || targetId;
  const docRef = doc(db, "components", targetId);

  isEditItemBusy = true;
  saveEditItemBtn.disabled = true;
  saveEditItemBtn.textContent = t("editItem.saving");

  try {
    await runTransaction(db, async (transaction) => {
      const snap = await transaction.get(docRef);
      if (!snap.exists()) throw new Error(t("toast.componentNotFound"));
      transaction.update(docRef, {
        engPartNumber,
        description,
        uom,
        minStock,
        stocks
      });
    });

    await loadAllComponents(true);
    await renderResults();
    editItemModal.classList.add("hidden");
    selectedEditItem = null;
    showToast(t("toast.editItemSuccess", { pn: targetPn }));
  } catch (err) {
    console.error("Edit item error:", err);
    editItemError.textContent = t("toast.editItemFailed", {
      error: err.message || "Firestore error"
    });
    editItemError.classList.remove("hidden");
  } finally {
    isEditItemBusy = false;
    saveEditItemBtn.disabled = false;
    saveEditItemBtn.textContent = t("editItem.saveBtn");
  }
});

openDeleteItemModalBtn.addEventListener("click", openDeleteItemModal);
closeDeleteItemModalBtn.addEventListener("click", closeDeleteItemModal);
cancelDeleteItemBtn.addEventListener("click", closeDeleteItemModal);
deleteItemModal.addEventListener("click", (e) => {
  if (e.target === deleteItemModal) closeDeleteItemModal();
});

deleteSearchInput.addEventListener("input", () => {
  renderDeleteItemList();
});

deleteItemList.addEventListener("click", (e) => {
  const row = e.target.closest(".delete-item-row");
  if (!row || !cachedComponents) return;
  const target = cachedComponents.find((item) => item.id === row.dataset.id);
  if (!target) return;
  selectedDeleteItem = target;
  const stocks = target.stocks || [];
  selectedDeleteLocations =
    stocks.length === 1 ? new Set([stocks[0].location]) : new Set();
  deleteConfirmCheckbox.checked = false;
  renderDeleteItemList();
  renderDeleteLocationsList();
  syncDeleteConfirmUI();
});

deleteLocationsList.addEventListener("change", (e) => {
  const checkbox = e.target.closest(".delete-loc-checkbox");
  if (!checkbox) return;
  if (checkbox.checked) {
    selectedDeleteLocations.add(checkbox.value);
  } else {
    selectedDeleteLocations.delete(checkbox.value);
  }
  renderDeleteLocationsList();
  syncDeleteConfirmUI();
});

deleteSelectAllLocsBtn.addEventListener("click", () => {
  if (!selectedDeleteItem) return;
  const stocks = selectedDeleteItem.stocks || [];
  const allSelected = stocks.every((s) => selectedDeleteLocations.has(s.location));
  selectedDeleteLocations = allSelected
    ? new Set()
    : new Set(stocks.map((s) => s.location));
  renderDeleteLocationsList();
  syncDeleteConfirmUI();
});

deleteConfirmCheckbox.addEventListener("change", syncDeleteConfirmUI);

confirmDeleteItemBtn.addEventListener("click", async () => {
  if (!isAdminAccount()) {
    showToast(t("toast.adminRequired"));
    return;
  }
  if (!selectedDeleteItem || !deleteConfirmCheckbox.checked) return;

  const targetId = selectedDeleteItem.id;
  const targetPn = selectedDeleteItem.partNumber || targetId;
  const targetLocs = new Set(selectedDeleteLocations);
  const initialLocCount = (selectedDeleteItem.stocks || []).length;
  if (initialLocCount > 1 && targetLocs.size === 0) return;

  isDeleteBusy = true;
  confirmDeleteItemBtn.disabled = true;
  confirmDeleteItemBtn.textContent = t("deleteItem.deleting");

  try {
    const outcome = await runTransaction(db, async (transaction) => {
      const docRef = doc(db, "components", targetId);
      const snap = await transaction.get(docRef);
      if (!snap.exists()) throw new Error(t("toast.componentNotFound"));

      const currentStocks = [...(snap.data().stocks || [])];
      if (currentStocks.length <= 1) {
        transaction.delete(docRef);
        return { deletedWholeDoc: true, removedCount: currentStocks.length };
      }

      const remaining = currentStocks.filter((s) => !targetLocs.has(s.location));
      if (remaining.length === 0) {
        transaction.delete(docRef);
        return { deletedWholeDoc: true, removedCount: currentStocks.length };
      }

      transaction.update(docRef, { stocks: remaining });
      return { deletedWholeDoc: false, removedCount: currentStocks.length - remaining.length };
    });

    await loadAllComponents(true);
    await renderResults();
    deleteItemModal.classList.add("hidden");
    selectedDeleteItem = null;
    selectedDeleteLocations = new Set();
    deleteConfirmCheckbox.checked = false;
    showToast(
      outcome.deletedWholeDoc
        ? t("toast.deleteItemSuccess", { pn: targetPn })
        : t("toast.deleteLocationsSuccess", { count: outcome.removedCount, pn: targetPn })
    );
  } catch (err) {
    console.error("Delete item error:", err);
    showToast(t("toast.deleteItemFailed", { error: err.message || "Firestore error" }));
  } finally {
    isDeleteBusy = false;
    syncDeleteConfirmUI();
  }
});

usersListContainer.addEventListener("change", async (e) => {
  const select = e.target.closest("select[data-field]");
  if (!select || !isAdminAccount()) return;

  const row = select.closest(".user-row");
  const targetUid = row?.dataset.uid;
  const field = select.dataset.field;
  const newValue = select.value;

  if (!targetUid || targetUid === currentUser.uid) return;

  try {
    const payload = { [field]: newValue };
    if (field === "status" && newValue === "approved") {
      payload.approvedAt = serverTimestamp();
      payload.approvedBy = currentUser.email || currentUser.uid;
    }

    await updateDoc(doc(db, "users", targetUid), payload);
    showToast(t("toast.userUpdated", { field, value: newValue }));
  } catch (err) {
    console.error("Update user error:", err);
    showToast(t("toast.userUpdateFailed"));
    renderUsersModalList();
  }
});

let debounceTimer;
searchInput.addEventListener("input", (e) => {
  const value = e.target.value;
  clearSearchBtn.classList.toggle("hidden", value.length === 0);

  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    searchQuery = value;
    visibleResultsLimit = RESULTS_PAGE_SIZE;
    renderResults();
  }, 180);
});

clearSearchBtn.addEventListener("click", () => {
  searchInput.value = "";
  searchQuery = "";
  visibleResultsLimit = RESULTS_PAGE_SIZE;
  clearSearchBtn.classList.add("hidden");
  renderResults();
  searchInput.focus();
});

filterPills.forEach((pill) => {
  pill.addEventListener("click", () => {
    filterPills.forEach((p) => p.classList.remove("active"));
    pill.classList.add("active");
    activeFilter = pill.dataset.filter;
    visibleResultsLimit = RESULTS_PAGE_SIZE;
    renderResults();
  });
});

showMoreResultsBtn.addEventListener("click", () => {
  visibleResultsLimit += RESULTS_PAGE_SIZE;
  renderResults();
});

resultsContainer.addEventListener("click", (e) => {
  const btn = e.target.closest('button[data-action="open-modal"]');
  if (!btn) return;
  openUpdateModal(btn.dataset.id);
});

modalLocationSelect.addEventListener("change", (e) => {
  if (!activeModalTarget) return;
  const selectedLoc = e.target.value;
  if (!selectedLoc) {
    activeModalTarget = {
      componentId: activeModalTarget.componentId,
      location: "",
      initialQty: null
    };
    syncModalLocationInfo(true);
    return;
  }
  const found = findStockEntry(activeModalTarget.componentId, selectedLoc);
  activeModalTarget = {
    componentId: activeModalTarget.componentId,
    location: selectedLoc,
    initialQty: found ? Number(found.stock.qty || 0) : 0
  };
  syncModalLocationInfo(true);
  qtyAmountInput.focus();
});

modeRadios.forEach((radio) => radio.addEventListener("change", updateModalPreview));
qtyAmountInput.addEventListener("input", updateModalPreview);
closeModalBtn.addEventListener("click", closeUpdateModal);
cancelModalBtn.addEventListener("click", closeUpdateModal);

updateModal.addEventListener("click", (e) => {
  if (e.target === updateModal) closeUpdateModal();
});

updateStockForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!isApprovedUser()) {
    showToast(t("toast.approvedSessionRequired"));
    closeUpdateModal();
    return;
  }
  if (!activeModalTarget || !activeModalTarget.location) {
    showToast(t("toast.locationRequired"));
    modalLocationSelect.focus();
    return;
  }

  const found = findStockEntry(activeModalTarget.componentId, activeModalTarget.location);
  if (!found) return;

  const amount = Number(qtyAmountInput.value);
  if (Number.isNaN(amount) || amount < 0) return;

  const mode = getSelectedMode();
  const action = mapModeToAction(mode);
  const targetComponentId = activeModalTarget.componentId;
  const targetLocation = activeModalTarget.location;
  const docRef = doc(db, "components", targetComponentId);

  saveStockBtn.disabled = true;
  saveStockBtn.textContent = t("modal.saving");

  try {
    const updatedQty = await runTransaction(db, async (transaction) => {
      const snap = await transaction.get(docRef);
      if (!snap.exists()) throw new Error(t("toast.componentNotFound"));

      const data = snap.data();
      const stocks = [...(data.stocks || [])];
      const idx = stocks.findIndex((s) => s.location === targetLocation);
      if (idx === -1) throw new Error(t("toast.locationNotFound"));

      const nextQty = calculateNextQty(Number(stocks[idx].qty || 0), mode, amount);
      stocks[idx] = { ...stocks[idx], qty: nextQty };

      transaction.update(docRef, { stocks });
      return nextQty;
    });

    await recordTransactionLog({
      partNumber: found.component.partNumber,
      action,
      location: targetLocation,
      amount,
      nextQty: updatedQty,
      uom: found.component.uom || "pcs"
    });

    await loadAllComponents(true);
    await renderResults();

    isLocationRevealedInModal = true;
    activeModalTarget = {
      componentId: targetComponentId,
      location: targetLocation,
      initialQty: Number(updatedQty)
    };

    const refreshedComponent = cachedComponents?.find((c) => c.id === targetComponentId);
    if (refreshedComponent) {
      rebuildModalLocationOptions(refreshedComponent, targetLocation);
    }

    qtyAmountInput.value = "";
    syncModalLocationInfo(false);

    showToast(
      t("toast.stockUpdated", {
        pn: found.component.partNumber,
        location: targetLocation,
        qty: updatedQty,
        uom: found.component.uom || "pcs"
      })
    );
  } catch (err) {
    console.error(err);
    showToast(err.message || t("toast.saveFailed"));
  } finally {
    saveStockBtn.disabled = false;
    saveStockBtn.textContent = t("modal.saveBtn");
  }
});

// Shortcut keyboard
document.addEventListener("keydown", (e) => {
  if (
    e.key === "/" &&
    document.activeElement !== searchInput &&
    loginSection.classList.contains("hidden") &&
    forgotPasswordModal.classList.contains("hidden") &&
    updateModal.classList.contains("hidden") &&
    usersModal.classList.contains("hidden") &&
    logsModal.classList.contains("hidden") &&
    csvModal.classList.contains("hidden") &&
    csvResultModal.classList.contains("hidden") &&
    addItemModal.classList.contains("hidden") &&
    addLocationConfirmModal.classList.contains("hidden") &&
    editItemModal.classList.contains("hidden") &&
    deleteItemModal.classList.contains("hidden")
  ) {
    e.preventDefault();
    searchInput.focus();
  }
  if (e.key === "Escape") {
    if (!adminMenuDropdown.classList.contains("hidden")) closeAdminMenu();
    else if (!csvResultModal.classList.contains("hidden")) closeCsvResultAndParent();
    else if (!addLocationConfirmModal.classList.contains("hidden")) closeAddLocationConfirmModal();
    else if (!forgotPasswordModal.classList.contains("hidden")) closeForgotPasswordModal();
    else if (!updateModal.classList.contains("hidden")) closeUpdateModal();
    else if (!addItemModal.classList.contains("hidden")) closeAddItemModal();
    else if (!editItemModal.classList.contains("hidden")) closeEditItemModal();
    else if (!deleteItemModal.classList.contains("hidden")) closeDeleteItemModal();
    else if (!csvModal.classList.contains("hidden")) closeCsvModal();
    else if (!usersModal.classList.contains("hidden")) closeUsersModal();
    else if (!logsModal.classList.contains("hidden")) closeLogsModal();
    else if (!loginSection.classList.contains("hidden")) closeLoginPanel();
  }
});

// Switch bahasa (EN / ID)
langButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    const nextLang = btn.dataset.lang;
    if (!nextLang || nextLang === getLanguage()) return;
    applyLanguage(nextLang);
  });
});

// Inisialisasi awal
applyLanguage(getLanguage());
loadAllComponents().catch((err) => console.error(err));