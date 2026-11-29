(() => {
  const list = document.querySelector("#project-folders");
  const section = document.querySelector("#folder-section");
  const statusLine = document.querySelector("#folder-status");
  const setupPath = "/api/packages/images/folders";
  const diagnosticsPath = "/api/packages/images";

  async function request(action, folder) {
    const response = await fetch(setupPath, {
      method: "POST",
      cache: "no-store",
      headers: {"Content-Type":"application/json"},
      body: JSON.stringify({action, folder}),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Folder connection could not be checked.");
    return data;
  }

  let pickerReady;
  function loadPicker() {
    if (!window.gapi) return Promise.reject(new Error("Google Picker did not load."));
    pickerReady ??= new Promise((resolve, reject) => {
      window.gapi.load("picker", {
        callback: resolve,
        onerror: () => reject(new Error("Google Picker did not load.")),
        ontimeout: () => reject(new Error("Google Picker took too long to load.")),
        timeout: 10000,
      });
    }).catch(error => {
      pickerReady = undefined;
      throw error;
    });
    return pickerReady;
  }

  async function openPicker(destination) {
    const [credentials] = await Promise.all([request("picker", destination.folder), loadPicker()]);
    const picker = window.google.picker;
    const view = new picker.DocsView(picker.ViewId.FOLDERS)
      .setIncludeFolders(true)
      .setSelectFolderEnabled(true)
      .setFileIds(destination.folder);
    return new Promise((resolve, reject) => {
      new picker.PickerBuilder()
        .addView(view)
        .setTitle(destination.project + " · Dashboard Upload")
        .setOrigin(location.origin)
        .setAppId(credentials.appId)
        .setDeveloperKey(credentials.developerKey)
        .setOAuthToken(credentials.token)
        .setCallback(result => {
          if (result.action === picker.Action.CANCEL) resolve(false);
          if (result.action === picker.Action.ERROR) reject(new Error("Google Picker could not connect."));
          if (result.action !== picker.Action.PICKED) return;
          if (result.docs?.length !== 1 || result.docs[0].id !== destination.folder) {
            reject(new Error("Choose the configured Dashboard Upload folder for this project."));
            return;
          }
          resolve(true);
        })
        .build()
        .setVisible(true);
    });
  }

  function showSummary(destinations) {
    const ready = destinations.filter(destination => destination.status === "writable").length;
    statusLine.textContent = ready + " of " + destinations.length + " project folders connected.";
  }

  function render(destinations) {
    const rows = destinations.map(destination => {
      const row = document.createElement("li");
      const details = document.createElement("div");
      const label = document.createElement("strong");
      const status = document.createElement("div");
      const button = document.createElement("button");
      label.textContent = destination.project;
      button.type = "button";
      button.textContent = "Choose folder";
      button.setAttribute("aria-label", "Choose Dashboard Upload folder for " + destination.project);
      function updateStatus() {
        const ready = destination.status === "writable";
        status.className = ready ? "status connected" : "status";
        status.textContent = ready ? "Connected" : destination.status === "authorization_required"
          ? "Needs access" : "Check required";
        button.hidden = ready;
      }
      updateStatus();
      button.addEventListener("click", async () => {
        button.disabled = true;
        statusLine.textContent = "Connecting " + destination.project + "…";
        try {
          if (await openPicker(destination)) {
            const checked = await request("check", destination.folder);
            destination.status = checked.status;
            updateStatus();
            if (checked.status !== "writable") throw new Error("Drive has not confirmed write access. Choose the folder again.");
          }
          showSummary(destinations);
        } catch (error) {
          statusLine.textContent = error.message;
        } finally {
          button.disabled = false;
        }
      });
      details.append(label, status);
      row.append(details, button);
      return row;
    });
    list.replaceChildren(...rows);
    section.hidden = false;
    showSummary(destinations);
  }

  fetch(diagnosticsPath, {cache:"no-store"}).then(async response => {
    if (!response.ok) throw new Error("Connect the company Drive to view project folders.");
    const {destinations, databaseWriteAccess} = await response.json();
    render(destinations);
    if (!databaseWriteAccess) statusLine.textContent = "Package image records cannot be saved in this environment.";
  }).catch(error => {
    statusLine.textContent = error.message;
  });
})();
