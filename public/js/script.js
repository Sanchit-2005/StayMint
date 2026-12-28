function notify(icon, text) {
  if (window.Swal) return window.Swal.fire({ icon, text });
  window.alert(text);
}

async function postJson(path, body) {
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(body),
  });
  if (response.status === 401) {
    window.location.assign("/login");
    return null;
  }
  if (!response.headers.get("content-type")?.includes("application/json")) {
    throw new Error("Unexpected server response. Please try again.");
  }
  const result = await response.json();
  if (!response.ok) throw new Error(result.message || "Request failed.");
  return result;
}

for (const form of document.querySelectorAll(".needs-validation")) {
  form.addEventListener("submit", (event) => {
    if (!form.checkValidity()) {
      event.preventDefault();
      event.stopPropagation();
    }
    form.classList.add("was-validated");
  });
}

const favorite = document.getElementById("favorite");
favorite?.addEventListener("click", async () => {
  if (favorite.disabled) return;
  favorite.disabled = true;
  try {
    const result = await postJson("/listings/favorite/" + favorite.dataset.id, {});
    if (!result) return;
    const icon = favorite.querySelector("i");
    icon.classList.toggle("fa-solid", result.isFavorite);
    icon.classList.toggle("fa-regular", !result.isFavorite);
    favorite.setAttribute("aria-pressed", String(result.isFavorite));
    notify("success", result.message);
  } catch (error) {
    notify("error", error.message);
  } finally {
    favorite.disabled = false;
  }
});
