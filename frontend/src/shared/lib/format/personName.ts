/**
 * Склонение имени человека из долгов для фраз «Вы должны Ахмеду», «Мария вернула».
 * Имя — свободный текст: склоняем только одно кириллическое слово с понятным окончанием,
 * остальное (латиница, «Ахмед ака», фамилии) оставляем как есть — так читается как несклоняемое.
 */

const SINGLE_CYRILLIC_WORD = /^[А-ЯЁа-яё-]+$/;

/** Мужские имена на -а/-я: без списка их пришлось бы склонять как женские. */
const MASCULINE_ON_A = new Set([
  'никита',
  'илья',
  'кузьма',
  'фома',
  'лука',
  'савва',
  'миша',
  'гоша',
  'паша',
  'ваня',
  'петя',
  'дима',
  'вова',
  'коля',
  'толя',
  'лёша',
  'леша',
  'серёжа',
  'сережа',
  'юра',
  'слава',
  'костя',
  'витя',
  'федя',
  'гриша',
  'стёпа',
  'степа',
  'боря',
  'жора',
  'рома',
  'тёма',
  'тема',
  'лёва',
  'лева',
  'данила',
  'добрыня',
  'муса',
  'иса',
  'яхья',
  'тоха',
]);

/** Однозначно женское имя: одно кириллическое слово на -а/-я, не из мужского списка. Неясное — мужское, как в макетах. */
export function isFeminineName(name: string): boolean {
  const word = name.trim();
  if (!SINGLE_CYRILLIC_WORD.test(word)) return false;
  const lower = word.toLowerCase();
  return /[ая]$/.test(lower) && !MASCULINE_ON_A.has(lower);
}

/** Дательный падеж: «Ахмеду», «Алексею», «Марии», «Анне». Непонятное возвращается как есть. */
export function toDative(name: string): string {
  const word = name.trim();
  if (!SINGLE_CYRILLIC_WORD.test(word)) return word;
  const stem = word.slice(0, -1);
  const last = word.slice(-1).toLowerCase();
  const isUpper = word === word.toUpperCase() && word.length > 1;
  const withEnding = (ending: string) => stem + (isUpper ? ending.toUpperCase() : ending);

  if (/ия$/i.test(word)) return withEnding('и');
  if (last === 'а' || last === 'я') return withEnding('е');
  if (last === 'й') return withEnding('ю');
  if (last === 'ь') return withEnding('ю');
  if (/[бвгджзклмнпрстфхцчшщ]/.test(last)) return word + (isUpper ? 'У' : 'у');
  return word;
}

/** Форма глагола прошедшего времени по имени: `pastVerb('Мария', 'вернул')` → «вернула». */
export function pastVerb(name: string, masculine: string): string {
  return isFeminineName(name) ? `${masculine}а` : masculine;
}
