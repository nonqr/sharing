const prohibitedWords = [
  /^(?:героин|кокаин|мефедрон|метадон|амфетамин|метамфетамин|гашиш|эфедрон|кетамин)(?:а|у|ом|е)?$/u,
  /^(?:наркотик(?:а|и|ов|ам|ами|ах)?|марихуан[ауые]|порнографи[яюи]|экстази|спайс(?:а|ом)?|мдма|лсд)$/u,
  /^п[ие]д(?:ик|ор(?:ас)?)(?:а|у|ом|е|и|ы|ов|ам|ами|ах)?$/u,
  /^бля(?:ть|д(?:ь|и|ю|ей|ям|ями|ях|ск\p{L}*|ств\p{L}*))?$/u,
  /^(?:(?:рас|за|от|вы|до|на|по)?пизд|долбо[её]б|муд(?:ак|ил|озвон)|у[её]б(?:ок|к)|гандон|гондон|шлюх)\p{L}*$/u,
  /^(?:(?:на|по|ни)?ху(?:й|я|ю|ем|е|и)|ху[её]в\p{L}*|хуесос\p{L}*)$/u,
  /^(?:(?:на|за|вы|от|по|про|раз|съ|пере|до|подъ)?[её]б(?:ать|ал[аио]?|ан\p{L}*|ись|уч\p{L}*)|сука|суки|сучара)$/u,
  /^(?:дебил|идиот|кретин|ублюдок|ублюдк)(?:а|у|ом|е|ы|и|ов|ам|ами|ах)?$/u,
];

const lookalikes = { a: "а", b: "в", c: "с", e: "е", h: "н", k: "к", m: "м", o: "о", p: "р", t: "т", x: "х", y: "у" };
const transliterated = /^(?:blya(?:d(?:y|i)?|t)?|pizd(?:a|ec|ets|et|it)|dolboe[bp]|pidor(?:as)?|huy|khuy|nahuy|nahui|nahuj|suka)$/;
const digits = { 0: "о", 3: "з", 6: "б", 9: "я" };

function containsProhibitedWord(value = "") {
  const text = value.normalize("NFKC").toLowerCase()
    .replace(/[\p{Cf}\p{M}]/gu, "");
  const compact = text
    .replace(/(?<=[\p{L}\p{N}])[._*·/\\|~!-]+(?=[\p{L}\p{N}])/gu, "")
    .replace(/(?<!\p{L})(?:\p{L}\s+){2,}\p{L}(?!\p{L})/gu, (word) => word.replace(/\s/g, ""));
  return [text, compact].some((variant) =>
    (variant.match(/[\p{L}\p{N}]+/gu) ?? []).some((token) => {
      const word = token.replace(/^\d+|\d+$/g, "");
      if (transliterated.test(word)) return true;
      const normalized = token.replace(/[abcehkmoptxy]/g, (letter) => lookalikes[letter]);
      const stripped = normalized.replace(/^\d+|\d+$/g, "");
      const substitutions = normalized.replace(/[0369]/g, (digit) => digits[digit]);
      return prohibitedWords.some((rule) => rule.test(stripped) || rule.test(substitutions));
    }),
  );
}

export function publicationIssue({ kind, title, description, exchange }) {
  return [
    [kind === "request" ? "Что нужно?" : "Название вещи", title],
    ["Описание", description],
    ["На что обменять", exchange],
  ].find(([, value]) => typeof value === "string" && containsProhibitedWord(value))?.[0];
}

export function checkPublication(publication) {
  const label = publicationIssue(publication);
  if (label)
    throw Object.assign(
      Error(`Поле «${label}» содержит слова, ограниченные правилами публикации. Проверьте текст перед повторной отправкой.`),
      { status: 422 },
    );
}
