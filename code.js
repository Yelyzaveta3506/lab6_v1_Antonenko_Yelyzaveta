// Модель HMM (експортована з ноутбука у model.json) та словник відомих слів
let model;
let vocab;

const $ = (id) => document.getElementById(id);

// Українські назви частин мови за початком тегу Brown (перше співпадіння)
const POS_NAMES = [
    [/^NP/, 'власна назва'], [/^NN|^NR/, 'іменник'], [/^PP|^PN/, 'займенник'],
    [/^VB/, 'дієслово'], [/^BE|^HV|^DO/, 'допоміжне дієслово'], [/^MD/, 'модальне дієслово'],
    [/^JJ/, 'прикметник'], [/^RB|^RN|^QL/, 'прислівник'], [/^RP|^TO/, 'частка'],
    [/^AT/, 'артикль'], [/^IN/, 'прийменник'], [/^CC|^CS/, 'сполучник'],
    [/^CD|^OD/, 'числівник'], [/^DT|^AB|^AP/, 'визначник / квантифікатор'],
    [/^W/, 'питальне слово'], [/^EX/, 'there (екзистенційне)'], [/^UH/, 'вигук'], [/^FW/, 'іноземне слово'],
];

// Назва частини мови для тегу (складені теги на кшталт PPS+BEZ беремо за першою частиною)
function posName(tag) {
    if (!/^[A-Z]/.test(tag)) return 'розділовий знак';
    const hit = POS_NAMES.find(([re]) => re.test(tag));
    return hit ? hit[1] : 'інше';
}

// Завантаження експортованої моделі з файлу JSON
fetch('model.json')
    .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
    })
    .then((data) => {
        model = data;
        // Словник = усі слова, що трапляються в матриці емісій B
        vocab = new Set(Object.values(model.B).flatMap(Object.keys));
        $('status').textContent = `Модель завантажено (${model.tags.length} тегів, ${vocab.size} слів).`;
        $('tagBtn').disabled = false;
    })
    .catch((err) => {
        $('status').textContent = `Не вдалося завантажити model.json (${err.message}).`;
    });

// Безпечний доступ до ключа (у корпусі є слова на кшталт "constructor")
const get = (obj, key, def) => (Object.hasOwn(obj, key) ? obj[key] : def);
// ln P(tag | prev) та ln P(word | tag); для непобачених пар — значення згладжування
const logA = (p, t) => get(model.A[p], t, model.A0[p]);
const logB = (t, w) => get(model.B[t], w, model.B0[t]);

// Клас невідомого слова за його формою (аналог assign_unk з ноутбука)
const PUNCT = /[!-\/:-@\[-`{-~]/; // ASCII-пунктуація, як string.punctuation у Python
function assignUnk(tok) {
    const chars = [...tok];
    if (/\p{Nd}/u.test(tok)) return '--unk_digit--';
    if (chars.some((c) => PUNCT.test(c) && c !== '-') || chars.every((c) => PUNCT.test(c))) return '--unk_punct--';
    if (/\p{Lu}/u.test(tok)) return '--unk_upper--';
    const core = tok.split('-').pop();
    for (const [suffix, cls] of model.suffixes) {
        if (core.endsWith(suffix)) return `--unk_${cls}--`;
    }
    if (core.endsWith('s') && !/(ss|us|is)$/.test(core)) return '--unk_plural--';
    return '--unk--';
}

// Алгоритм Вітербі: найімовірніша послідовність тегів для масиву слів
function viterbi(words) {
    const tags = model.tags;
    const n = words.length;
    // Матриця переходів ln A[j][k] розгортається один раз, щоб не шукати її в циклі
    const A = tags.map((p) => tags.map((t) => logA(p, t)));
    const prob = []; // prob[i][k] — найкраща ln-ймовірність шляху, що закінчується тегом k на позиції i
    const path = []; // path[i][k] — індекс попереднього тегу на цьому шляху

    // Ініціалізація: перехід зі стартового стану --s-- та емісія першого слова
    prob[0] = tags.map((t) => logA('--s--', t) + logB(t, words[0]));

    // Пряме проходження
    for (let i = 1; i < n; i++) {
        prob[i] = [];
        path[i] = [];
        tags.forEach((t, k) => {
            let best = -Infinity;
            let arg = 0;
            tags.forEach((_, j) => {
                const score = prob[i - 1][j] + A[j][k];
                if (score > best) { best = score; arg = j; }
            });
            prob[i][k] = best + logB(t, words[i]);
            path[i][k] = arg;
        });
    }

    // Зворотне проходження: від найкращого кінцевого тегу до початку
    let k = prob[n - 1].indexOf(Math.max(...prob[n - 1]));
    const result = [];
    for (let i = n - 1; i >= 0; i--) {
        result[i] = tags[k];
        if (i > 0) k = path[i][k];
    }
    return result;
}

// Розбиває текст на токени: скорочення (Mr.), слова (з апострофами, дефісами, числами) та окремі знаки
const TOKEN_RE = /(?:Mr|Mrs|Dr)\.|[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+|[.,]\p{N}+)*|\S/gu;

// Визначає частини мови для кожного рядка тексту та виводить таблицю
function tagText() {
    const body = $('result').tBodies[0];
    body.replaceChildren();
    let unknown = 0;

    for (const line of $('textInput').value.split('\n')) {
        const words = (line.match(TOKEN_RE) || []).map((w) => w.replace('’', "'"));
        if (!words.length) continue;

        // Невідомі слова замінюємо класом за формою, як при навчанні
        const prep = words.map((w) => (vocab.has(w) ? w : assignUnk(w)));
        const tags = viterbi(prep);

        words.forEach((w, i) => {
            const row = body.insertRow();
            const known = vocab.has(w);
            if (!known) { row.className = 'unk'; unknown++; }
            row.insertCell().textContent = w;
            row.insertCell().textContent = tags[i];
            row.insertCell().textContent = posName(tags[i]);
        });
    }

    $('result').hidden = !body.rows.length;
    $('note').textContent = body.rows.length
        ? `Токенів: ${body.rows.length}, невідомих словнику (курсив): ${unknown}.`
        : 'Введіть текст.';
}

$('tagBtn').addEventListener('click', tagText);
