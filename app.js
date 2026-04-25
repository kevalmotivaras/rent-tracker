const STORAGE_KEY = "splitNestStateV2";
const LEGACY_STORAGE_KEY = "splitNestStateV1";
const SUPABASE_KEY_STORAGE = "splitNestSupabaseAnonKey";
const SUPABASE_URL = "https://haqbwcjqveibyshfzmzs.supabase.co";
const SUPABASE_TABLE = "splitnest_state";
const SUPABASE_ROW_ID = "main";

const state = loadState();
state.selectedMonth = state.selectedMonth || toMonthKey(new Date());
ensureMonthRecord(state.selectedMonth);
let supabaseClient = null;
let cloudSaveTimer = null;

const memberForm = document.getElementById("member-form");
const memberNameInput = document.getElementById("member-name");
const memberList = document.getElementById("member-list");
const selectedMonthSelect = document.getElementById("selected-month");
const jumpMonthInput = document.getElementById("jump-month");
const openMonthBtn = document.getElementById("open-month-btn");
const monthForm = document.getElementById("month-form");
const wifiAmountInput = document.getElementById("wifi-amount");
const summaryCards = document.getElementById("summary-cards");
const rentBody = document.getElementById("rent-body");
const wifiBody = document.getElementById("wifi-body");
const historyList = document.getElementById("history-list");
const nextMonthBtn = document.getElementById("next-month-btn");
const supabaseForm = document.getElementById("supabase-form");
const supabaseAnonKeyInput = document.getElementById("supabase-anon-key");
const cloudSaveBtn = document.getElementById("cloud-save-btn");
const cloudLoadBtn = document.getElementById("cloud-load-btn");
const cloudStatus = document.getElementById("cloud-status");

memberForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const rawName = memberNameInput.value.trim();
  if (!rawName) return;

  const exists = state.members.some(
    (member) => member.name.toLowerCase() === rawName.toLowerCase(),
  );
  if (exists) {
    alert("This member already exists.");
    return;
  }

  const member = { id: crypto.randomUUID(), name: rawName };
  state.members.push(member);
  syncMemberPayments();
  memberNameInput.value = "";
  saveAndRender();
});

monthForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const month = state.selectedMonth;
  ensureMonthRecord(month);

  const wifiAmount = Number.parseFloat(wifiAmountInput.value);
  state.months[month].wifiAmount = Number.isFinite(wifiAmount) ? wifiAmount : 0;

  saveAndRender();
});

selectedMonthSelect.addEventListener("change", () => {
  state.selectedMonth = selectedMonthSelect.value;
  ensureMonthRecord(state.selectedMonth);
  syncJumpInputWithSelectedMonth();
  saveAndRender();
});

openMonthBtn.addEventListener("click", () => {
  const month = (jumpMonthInput.value || "").trim();
  if (!isMonthKey(month)) {
    setCloudStatus("Choose a valid month to open or create.");
    return;
  }

  state.selectedMonth = month;
  ensureMonthRecord(month);
  saveAndRender();
});

nextMonthBtn.addEventListener("click", () => {
  ensureMonthRecord(state.selectedMonth);
  const nextMonth = getNextMonthKey(state.selectedMonth);
  const currentRecord = state.months[state.selectedMonth];

  if (state.months[nextMonth]) {
    const shouldOverwrite = confirm(
      `${formatMonth(nextMonth)} already exists. Replace it with a fresh copy from ${formatMonth(state.selectedMonth)}?`,
    );
    if (!shouldOverwrite) return;
  }

  state.months[nextMonth] = {
    month: nextMonth,
    wifiAmount: currentRecord.wifiAmount,
    rentByMember: {},
    payments: {
      rent: {},
      wifi: {},
    },
  };

  for (const member of state.members) {
    const rentDue = Number(currentRecord.rentByMember?.[member.id] || 0);
    state.months[nextMonth].rentByMember[member.id] = Number.isFinite(rentDue)
      ? rentDue
      : 0;
    state.months[nextMonth].payments.rent[member.id] = {
      paid: false,
      date: "",
    };
    state.months[nextMonth].payments.wifi[member.id] = {
      paid: false,
      date: "",
    };
  }

  state.selectedMonth = nextMonth;
  saveAndRender();
});

supabaseForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const anonKey = supabaseAnonKeyInput.value.trim();
  if (!anonKey) {
    setCloudStatus("Add your Supabase anon key to connect.");
    return;
  }

  localStorage.setItem(SUPABASE_KEY_STORAGE, anonKey);
  initializeSupabaseClient(anonKey);
  setCloudStatus("Supabase connected. Loading cloud data...");
  await loadCloudState({ mergeIfMissing: true, showNoDataMessage: true });
});

cloudSaveBtn.addEventListener("click", async () => {
  await saveCloudState({ announce: true });
});

cloudLoadBtn.addEventListener("click", async () => {
  await loadCloudState({ mergeIfMissing: false, showNoDataMessage: true });
});

rentBody.addEventListener("change", handlePaymentChange("rent"));
wifiBody.addEventListener("change", handlePaymentChange("wifi"));

function handlePaymentChange(category) {
  return (event) => {
    const target = event.target;
    const memberId = target.dataset.memberId;
    if (!memberId) return;

    const monthRecord = state.months[state.selectedMonth];
    if (!monthRecord) return;

    if (category === "rent" && target.type === "number") {
      const rentDue = Number.parseFloat(target.value);
      monthRecord.rentByMember[memberId] = Number.isFinite(rentDue)
        ? rentDue
        : 0;
      saveAndRender();
      return;
    }

    const payment = monthRecord.payments[category][memberId];
    if (!payment) return;

    if (target.type === "checkbox") {
      payment.paid = target.checked;
      if (payment.paid && !payment.date) {
        payment.date = toDateInputValue(new Date());
      }
      if (!payment.paid) {
        payment.date = "";
      }
    }

    if (target.type === "date") {
      payment.date = target.value;
      if (target.value) {
        payment.paid = true;
      }
    }

    saveAndRender();
  };
}

function render() {
  renderMembers();
  renderMonthSelector();
  syncJumpInputWithSelectedMonth();
  renderMonthAmounts();
  renderSummary();
  renderPaymentsTable("rent", rentBody);
  renderPaymentsTable("wifi", wifiBody);
  renderHistory();
}

function renderMembers() {
  if (state.members.length === 0) {
    memberList.innerHTML =
      "<li><span class='member-name'>No members yet</span></li>";
    return;
  }

  memberList.innerHTML = state.members
    .map(
      (member) => `
        <li>
          <span class="member-name">${escapeHtml(member.name)}</span>
          <span class="member-actions">
            <button type="button" data-remove-id="${member.id}">Remove</button>
          </span>
        </li>
      `,
    )
    .join("");

  memberList.querySelectorAll("button[data-remove-id]").forEach((button) => {
    button.addEventListener("click", () => {
      const memberId = button.dataset.removeId;
      state.members = state.members.filter((member) => member.id !== memberId);

      for (const monthRecord of Object.values(state.months)) {
        delete monthRecord.payments.rent[memberId];
        delete monthRecord.payments.wifi[memberId];
        delete monthRecord.rentByMember[memberId];
      }

      saveAndRender();
    });
  });
}

function renderMonthSelector() {
  const months = getSortedMonths();
  if (!months.includes(state.selectedMonth)) {
    months.unshift(state.selectedMonth);
  }

  selectedMonthSelect.innerHTML = months
    .map(
      (month) =>
        `<option value="${month}" ${month === state.selectedMonth ? "selected" : ""}>${formatMonth(month)}</option>`,
    )
    .join("");
}

function syncJumpInputWithSelectedMonth() {
  jumpMonthInput.value = state.selectedMonth;
}

function renderMonthAmounts() {
  const monthRecord = state.months[state.selectedMonth];
  wifiAmountInput.value = toCurrencyInput(monthRecord.wifiAmount);
}

function renderSummary() {
  const monthRecord = state.months[state.selectedMonth];
  const memberCount = state.members.length;
  const rentTotal = state.members.reduce(
    (sum, member) => sum + Number(monthRecord.rentByMember[member.id] || 0),
    0,
  );
  const wifiSplit = memberCount ? monthRecord.wifiAmount / memberCount : 0;

  const rentPaidCount = countPaid(monthRecord.payments.rent);
  const wifiPaidCount = countPaid(monthRecord.payments.wifi);

  summaryCards.innerHTML = `
    <article class="summary-card">
      <h4>Rent</h4>
      <p>Total due: <span class="strong">${formatMoney(rentTotal)}</span></p>
      <p>Room-based values per member</p>
      <p>Paid: ${rentPaidCount}/${memberCount}</p>
    </article>
    <article class="summary-card">
      <h4>WiFi</h4>
      <p>Total: <span class="strong">${formatMoney(monthRecord.wifiAmount)}</span></p>
      <p>Per person: <span class="strong">${formatMoney(wifiSplit)}</span></p>
      <p>Paid: ${wifiPaidCount}/${memberCount}</p>
    </article>
  `;
}

function renderPaymentsTable(category, tbody) {
  if (state.members.length === 0) {
    const colspan = category === "rent" ? 4 : 3;
    tbody.innerHTML = `<tr><td colspan="${colspan}" class="empty-row">Add members to start tracking payments.</td></tr>`;
    return;
  }

  const monthRecord = state.months[state.selectedMonth];

  if (category === "rent") {
    tbody.innerHTML = state.members
      .map((member) => {
        const payment = monthRecord.payments.rent[member.id] || {
          paid: false,
          date: "",
        };
        const rentDue = Number(monthRecord.rentByMember[member.id] || 0);
        return `
          <tr>
            <td>${escapeHtml(member.name)}</td>
            <td>
              <input
                type="number"
                min="0"
                step="0.01"
                data-member-id="${member.id}"
                value="${toCurrencyInput(rentDue)}"
                aria-label="Rent due for ${escapeHtml(member.name)}"
              />
            </td>
            <td>
              <input
                type="checkbox"
                data-member-id="${member.id}"
                ${payment.paid ? "checked" : ""}
                aria-label="Mark ${escapeHtml(member.name)} paid rent"
              />
            </td>
            <td>
              <input
                type="date"
                data-member-id="${member.id}"
                value="${payment.date || ""}"
                aria-label="Rent payment date for ${escapeHtml(member.name)}"
              />
            </td>
          </tr>
        `;
      })
      .join("");
    return;
  }

  tbody.innerHTML = state.members
    .map((member) => {
      const payment = monthRecord.payments.wifi[member.id] || {
        paid: false,
        date: "",
      };
      return `
        <tr>
          <td>${escapeHtml(member.name)}</td>
          <td>
            <input
              type="checkbox"
              data-member-id="${member.id}"
              ${payment.paid ? "checked" : ""}
              aria-label="Mark ${escapeHtml(member.name)} paid wifi"
            />
          </td>
          <td>
            <input
              type="date"
              data-member-id="${member.id}"
              value="${payment.date || ""}"
              aria-label="WiFi payment date for ${escapeHtml(member.name)}"
            />
          </td>
        </tr>
      `;
    })
    .join("");
}

function renderHistory() {
  const months = getSortedMonths();
  historyList.innerHTML = months
    .map((month) => {
      const record = state.months[month];
      const memberCount = state.members.length;
      const rentPaid = countPaid(record.payments.rent);
      const wifiPaid = countPaid(record.payments.wifi);
      const complete =
        memberCount > 0 && rentPaid === memberCount && wifiPaid === memberCount;

      return `
        <li>
          <span>${formatMonth(month)} | Rent ${rentPaid}/${memberCount} | WiFi ${wifiPaid}/${memberCount}</span>
          <span class="month-chip ${complete ? "chip-ok" : "chip-progress"}">${complete ? "Complete" : "In Progress"}</span>
        </li>
      `;
    })
    .join("");
}

function ensureMonthRecord(month) {
  if (!state.months[month]) {
    state.months[month] = {
      month,
      wifiAmount: 0,
      rentByMember: {},
      payments: {
        rent: {},
        wifi: {},
      },
    };
  }

  migrateMonthRecord(state.months[month]);
  syncMemberPayments();
}

function migrateMonthRecord(monthRecord) {
  monthRecord.wifiAmount = Number(monthRecord.wifiAmount || 0);
  monthRecord.rentByMember = monthRecord.rentByMember || {};
  monthRecord.payments = monthRecord.payments || { rent: {}, wifi: {} };
  monthRecord.payments.rent = monthRecord.payments.rent || {};
  monthRecord.payments.wifi = monthRecord.payments.wifi || {};

  if (
    monthRecord.rentAmount !== undefined &&
    (!monthRecord.rentByMember ||
      Object.keys(monthRecord.rentByMember).length === 0)
  ) {
    const memberCount = state.members.length;
    const fallbackSplit = memberCount
      ? Number(monthRecord.rentAmount || 0) / memberCount
      : 0;
    for (const member of state.members) {
      monthRecord.rentByMember[member.id] = fallbackSplit;
    }
  }

  delete monthRecord.rentAmount;
}

function syncMemberPayments() {
  for (const monthRecord of Object.values(state.months)) {
    migrateMonthRecord(monthRecord);

    for (const member of state.members) {
      if (!monthRecord.payments.rent[member.id]) {
        monthRecord.payments.rent[member.id] = { paid: false, date: "" };
      }
      if (!monthRecord.payments.wifi[member.id]) {
        monthRecord.payments.wifi[member.id] = { paid: false, date: "" };
      }
      if (monthRecord.rentByMember[member.id] === undefined) {
        monthRecord.rentByMember[member.id] = 0;
      }
    }

    const validMemberIds = new Set(state.members.map((member) => member.id));
    for (const category of ["rent", "wifi"]) {
      for (const memberId of Object.keys(monthRecord.payments[category])) {
        if (!validMemberIds.has(memberId)) {
          delete monthRecord.payments[category][memberId];
        }
      }
    }

    for (const memberId of Object.keys(monthRecord.rentByMember)) {
      if (!validMemberIds.has(memberId)) {
        delete monthRecord.rentByMember[memberId];
      }
    }
  }
}

function countPaid(paymentMap) {
  return Object.values(paymentMap).reduce(
    (total, payment) => total + (payment && payment.paid ? 1 : 0),
    0,
  );
}

function saveAndRender() {
  saveState();
  render();
  scheduleCloudSave();
}

function scheduleCloudSave() {
  if (!supabaseClient) return;
  if (cloudSaveTimer) {
    clearTimeout(cloudSaveTimer);
  }
  cloudSaveTimer = setTimeout(async () => {
    cloudSaveTimer = null;
    await saveCloudState({ announce: false });
  }, 450);
}

function bootstrapSupabase() {
  const savedAnonKey = localStorage.getItem(SUPABASE_KEY_STORAGE);
  if (savedAnonKey) {
    supabaseAnonKeyInput.value = savedAnonKey;
    initializeSupabaseClient(savedAnonKey);
    setCloudStatus("Supabase key restored. Loading cloud data...");
    loadCloudState({ mergeIfMissing: true, showNoDataMessage: false });
    return;
  }

  setCloudStatus("Supabase is optional. Add anon key to enable cloud sync.");
}

function initializeSupabaseClient(anonKey) {
  if (!window.supabase || typeof window.supabase.createClient !== "function") {
    setCloudStatus("Supabase SDK failed to load.");
    return;
  }

  supabaseClient = window.supabase.createClient(SUPABASE_URL, anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

function getSupabaseClient() {
  return supabaseClient;
}

async function saveCloudState({ announce }) {
  const client = getSupabaseClient();
  if (!client) {
    if (announce) {
      setCloudStatus("Connect Supabase first by adding your anon key.");
    }
    return false;
  }

  if (announce) {
    setCloudStatus("Saving to Supabase...");
  }

  const payload = {
    members: state.members,
    months: state.months,
    selectedMonth: state.selectedMonth,
  };

  const { error } = await client.from(SUPABASE_TABLE).upsert(
    {
      id: SUPABASE_ROW_ID,
      payload,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "id" },
  );

  if (error) {
    if (announce) {
      setCloudStatus(`Cloud save failed: ${error.message}`);
    }
    return false;
  }

  if (announce) {
    setCloudStatus("Cloud save complete.");
  }
  return true;
}

async function loadCloudState({ mergeIfMissing, showNoDataMessage }) {
  const client = getSupabaseClient();
  if (!client) {
    setCloudStatus("Connect Supabase first by adding your anon key.");
    return false;
  }

  const { data, error } = await client
    .from(SUPABASE_TABLE)
    .select("payload")
    .eq("id", SUPABASE_ROW_ID)
    .maybeSingle();

  if (error) {
    setCloudStatus(`Cloud load failed: ${error.message}`);
    return false;
  }

  if (!data || !data.payload) {
    if (mergeIfMissing) {
      const saved = await saveCloudState({ announce: false });
      if (saved) {
        setCloudStatus(
          "No cloud data existed. Current local data is now saved to cloud.",
        );
      }
      return saved;
    }

    if (showNoDataMessage) {
      setCloudStatus("No cloud data found yet.");
    }
    return false;
  }

  if (!isValidPayload(data.payload)) {
    setCloudStatus("Cloud payload format is invalid.");
    return false;
  }

  state.members = Array.isArray(data.payload.members)
    ? data.payload.members
    : [];
  state.months =
    data.payload.months && typeof data.payload.months === "object"
      ? data.payload.months
      : {};
  state.selectedMonth = data.payload.selectedMonth || toMonthKey(new Date());
  ensureMonthRecord(state.selectedMonth);
  saveState();
  render();
  setCloudStatus("Loaded latest cloud data.");
  return true;
}

function setCloudStatus(message) {
  cloudStatus.textContent = message;
}

function isValidPayload(payload) {
  if (!payload || typeof payload !== "object") return false;
  if (!Array.isArray(payload.members)) return false;
  if (!payload.months || typeof payload.months !== "object") return false;
  return true;
}

function loadState() {
  const initial =
    readLocalState(STORAGE_KEY) || readLocalState(LEGACY_STORAGE_KEY);
  if (!initial) {
    return {
      members: [],
      months: {},
    };
  }

  return initial;
}

function readLocalState(key) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed.members) || typeof parsed.months !== "object") {
      return null;
    }

    return {
      members: parsed.members,
      months: parsed.months,
      selectedMonth: parsed.selectedMonth,
    };
  } catch (error) {
    console.error("Failed to load state:", error);
    return null;
  }
}

function saveState() {
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      members: state.members,
      months: state.months,
      selectedMonth: state.selectedMonth,
    }),
  );
}

function toMonthKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function isMonthKey(value) {
  return /^\d{4}-\d{2}$/.test(value);
}

function getNextMonthKey(monthKey) {
  const [year, month] = monthKey.split("-").map(Number);
  const next = new Date(year, month, 1);
  return toMonthKey(next);
}

function toDateInputValue(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatMonth(monthKey) {
  const [year, month] = monthKey.split("-").map(Number);
  const date = new Date(year, month - 1, 1);
  return date.toLocaleDateString(undefined, { month: "long", year: "numeric" });
}

function formatMoney(amount) {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `$${safe.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function toCurrencyInput(value) {
  if (!Number.isFinite(value)) return "0.00";
  return Number(value).toFixed(2);
}

function getSortedMonths() {
  return Object.keys(state.months).sort((a, b) => b.localeCompare(a));
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

bootstrapSupabase();
saveAndRender();
