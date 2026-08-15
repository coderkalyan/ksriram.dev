// Copy-to-clipboard for pre-rendered code blocks. Highlighting is baked into
// the HTML by scripts/shiki.mjs, so this is the only script a code block needs.

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // The async API is unavailable in insecure contexts and denied outright by
    // some embedded webviews; the selection dance still works there.
    const scratch = document.createElement("textarea");
    scratch.value = text;
    scratch.setAttribute("readonly", "");
    scratch.style.position = "fixed";
    scratch.style.top = "0";
    scratch.style.opacity = "0";
    document.body.append(scratch);
    scratch.select();

    const copied = document.execCommand("copy");
    scratch.remove();
    return copied;
  }
}

document.querySelectorAll(".code-block__copy").forEach((button) => {
  button.addEventListener("click", async () => {
    // textContent, not innerText: Shiki emits one span per line separated by
    // real newline text nodes, so this is the exact source.
    const code = button.closest(".code-block").querySelector("code").textContent;

    button.textContent = (await copy(code)) ? button.dataset.copied : "Failed";
    setTimeout(() => {
      button.textContent = button.dataset.copy;
    }, 1500);
  });
});
