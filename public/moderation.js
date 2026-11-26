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
const requestTransliterations = [
  /^(?:bl(?:ya|ia|ja)(?:t|d(?:a|i|y|yu|ey|ej|sk[a-z]*|stv[a-z]*)?)?|(?:ras|za|ot|vy|do|na|po)?pizd[a-z]*)$/,
  /^(?:(?:na|po|ni)?(?:kh|h|x)u(?:y|i|j|ya|ia|yu|em|e)|(?:kh|h|x)ue(?:v|sos)[a-z]*)$/,
  /^(?:(?:na|za|vy|ot|po|pro|raz|s|pere|do|pod)?(?:y|j)?eb(?:at|al[aio]?|an[a-z]*|is|uch[a-z]*)|dolbo(?:y|j)?e[bp][a-z]*|(?:u|y)(?:y|j)?eb(?:ok|k[a-z]*))$/,
  /^(?:s[uy]k[ai]|suchara|p[ie]d(?:ik|or(?:as)?)(?:a|u|om|e|i|y|ov|am|ami|ah|akh)?|(?:mud(?:ak|il|ozvon)|g[ao]ndon|shl(?:yu|iu)h)[a-z]*)$/,
];
const latinLetters = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh",
  з: "z", и: "i", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o",
  п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "ts",
  ч: "ch", ш: "sh", щ: "shch", ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya",
};

function matchesProhibitedToken(token, isRequest) {
  const word = token.replace(/^\d+|\d+$/g, "");
  if (transliterated.test(word)) return true;
  if (isRequest && /[a-z]/.test(word)) {
    const mixedWord = word.replace(/[а-яё]/g, (letter) => latinLetters[letter]);
    const withDigits = token.replace(/[а-яё0369]/g, (letter) => latinLetters[digits[letter] ?? letter])
      .replace(/^\d+|\d+$/g, "");
    if ([mixedWord, withDigits].some((latin) => {
      const shortened = latin.replace(/([a-z])\1+/g, "$1");
      return requestTransliterations.some((rule) => rule.test(latin) || rule.test(shortened));
    })) return true;
  }
  const normalized = token.replace(/[abcehkmoptxy]/g, (letter) => lookalikes[letter]);
  const stripped = normalized.replace(/^\d+|\d+$/g, "");
  const substitutions = normalized.replace(/[0369]/g, (digit) => digits[digit]);
  return prohibitedWords.some((rule) => rule.test(stripped) || rule.test(substitutions));
}

function containsProhibitedWord(value, isRequest) {
  const text = value.normalize("NFKC").toLowerCase()
    .replace(/[\p{Cf}\p{M}]/gu, "");
  const compact = text
    .replace(/(?<=[\p{L}\p{N}])[._*·/\\|~!-]+(?=[\p{L}\p{N}])/gu, "")
    .replace(/(?<!\p{L})(?:\p{L}\s+){2,}\p{L}(?!\p{L})/gu, (word) => word.replace(/\s/g, ""));
  return [text, compact].some((variant) =>
    (variant.match(/[\p{L}\p{N}]+/gu) ?? []).some((token) => {
      if (matchesProhibitedToken(token, isRequest)) return true;
      if (!isRequest) return false;
      const shortened = token.replace(/([\p{L}\p{N}])\1+/gu, "$1");
      return shortened !== token && matchesProhibitedToken(shortened, true);
    }),
  );
}

export function publicationIssue({ kind, title, description, exchange }) {
  return [
    [kind === "request" ? "Что нужно?" : "Название вещи", title],
    ["Описание", description],
    ["На что обменять", exchange],
  ].find(([, value]) => typeof value === "string" && containsProhibitedWord(value, kind === "request"))?.[0];
}

export function checkPublication(publication) {
  const label = publicationIssue(publication);
  if (label)
    throw Object.assign(
      Error(publication.kind === "request"
        ? "Поле содержит слова, ограниченные правилами публикации. При повторных попытках Ваш аккаунт будет заблокирован"
        : `Поле «${label}» содержит слова, ограниченные правилами публикации. Проверьте текст перед повторной отправкой.`),
      { status: 422 },
    );
}
