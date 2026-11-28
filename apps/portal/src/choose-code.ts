import { CODE_CHECK_PATH } from "./pages/creators.tsx";

/**
 * **The code chooser's live check**: a small script, never
 * needed, that asks the creators' host whether the word typed is free and
 * the right shape, and says so under the field. Without it, the form
 * itself answers on submit.
 */
export const chooseCodeScript = `(() => {
  const input = document.querySelector('input[name="word"]');
  const out = document.getElementById("word-check");
  if (!input || !out) return;
  let timer;
  const check = async () => {
    const word = input.value.trim();
    if (word === "") {
      out.textContent = "";
      return;
    }
    const response = await fetch("${CODE_CHECK_PATH}?word=" + encodeURIComponent(word));
    if (!response.ok) return;
    const answer = await response.json();
    out.textContent = answer.free ? answer.word + " is free." : answer.problem;
  };
  input.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(check, 250);
  });
})();
`;
