/*
 * Resume chat assistant.
 *
 * Works with no API key and no server: answers are built from the résumé content
 * that is already on the page, so they stay in sync when the HTML is edited.
 *
 * Optional real-LLM mode: set CHAT_API_URL to a server-side endpoint you control
 * (it must keep the API key on the server - never put a secret key in this file,
 * everything here is public). The endpoint receives
 *     POST { "message": "...", "history": [{role, content}], "resume": "..." }
 * and must return { "reply": "..." }. If it fails, the built-in answers are used.
 */
(function () {
    'use strict';

    var CHAT_API_URL = '';

    document.addEventListener('DOMContentLoaded', function () {
        var container = document.querySelector('.chatbot-container');
        var toggle = document.querySelector('.chatbot-toggle');
        if (!container || !toggle) return;

        var closeBtn = container.querySelector('.chatbot-close');
        var messages = container.querySelector('.chatbot-messages');
        var input = container.querySelector('.chatbot-text');
        var sendBtn = container.querySelector('.chatbot-send');
        var suggestions = container.querySelector('.chatbot-suggestions');

        var resume = readResume();
        var history = [];
        var busy = false;

        // ---- open / close ---------------------------------------------------
        function setOpen(open) {
            container.classList.toggle('active', open);
            toggle.setAttribute('aria-expanded', String(open));
            if (open) input.focus();
        }
        toggle.addEventListener('click', function () {
            setOpen(!container.classList.contains('active'));
        });
        closeBtn.addEventListener('click', function () {
            setOpen(false);
            toggle.focus();
        });
        document.addEventListener('keydown', function (e) {
            if (e.key === 'Escape' && container.classList.contains('active')) setOpen(false);
        });

        // ---- sending --------------------------------------------------------
        sendBtn.addEventListener('click', function () { send(input.value); });
        input.addEventListener('keydown', function (e) {
            // isComposing: Enter that confirms Japanese IME conversion must not send
            if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) send(input.value);
        });
        suggestions.addEventListener('click', function (e) {
            var button = e.target.closest('button');
            if (button) send(button.textContent);
        });

        function send(text) {
            text = (text || '').trim();
            if (!text || busy) return;
            busy = true;
            input.value = '';
            addMessage(text, 'user');
            var typing = showTyping();

            getReply(text).then(function (reply) {
                typing.remove();
                addMessage(reply, 'bot');
                history.push({ role: 'user', content: text }, { role: 'assistant', content: reply });
                busy = false;
            });
        }

        function getReply(text) {
            var local = function () {
                return new Promise(function (resolve) {
                    setTimeout(function () { resolve(answer(text, resume)); }, 450);
                });
            };
            if (!CHAT_API_URL) return local();

            return fetch(CHAT_API_URL, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ message: text, history: history.slice(-10), resume: resume.plainText })
            })
                .then(function (res) {
                    if (!res.ok) throw new Error('chat endpoint responded with ' + res.status);
                    return res.json();
                })
                .then(function (data) {
                    if (!data || !data.reply) throw new Error('chat endpoint returned no reply');
                    return String(data.reply);
                })
                .catch(function (err) {
                    console.warn('Chat endpoint failed, using built-in answers.', err);
                    return answer(text, resume);
                });
        }

        function addMessage(text, sender) {
            var div = document.createElement('div');
            div.className = 'message ' + sender + '-message';
            div.textContent = text;
            messages.appendChild(div);
            messages.scrollTop = messages.scrollHeight;
        }

        function showTyping() {
            var div = document.createElement('div');
            div.className = 'typing-indicator';
            div.innerHTML = '<span></span><span></span><span></span>';
            messages.appendChild(div);
            messages.scrollTop = messages.scrollHeight;
            return div;
        }
    });

    // =========================================================================
    // Read the résumé from the page
    // =========================================================================
    function text(el) {
        return el ? el.textContent.replace(/\s+/g, ' ').trim() : '';
    }

    function all(root, selector) {
        return Array.prototype.slice.call(root.querySelectorAll(selector));
    }

    function readResume() {
        var data = { jobs: [], sections: {}, skills: [], services: [], about: {} };

        all(document, '#about .about-txt-wrap li').forEach(function (li) {
            var key = text(li.querySelector('.profile-tit')).toLowerCase();
            var valueEl = li.querySelector('.about-val');
            var value = valueEl ? text(valueEl) : text(li).replace(/^[^:：]*[:：]\s*/, '');
            if (key) data.about[key] = value;
        });

        data.skills = all(document, '#skill [data-skill], #skill .skill-layout img').map(function (el) {
            return el.getAttribute('data-skill') || el.alt;
        });

        // the carousel clones its slides, so de-duplicate
        all(document, '#service .service-title').forEach(function (el) {
            var t = text(el);
            if (data.services.indexOf(t) === -1) data.services.push(t);
        });

        all(document, '#experience .experience-card').forEach(function (card) {
            var name = text(card.querySelector('.company-name'));
            var period = text(card.querySelector('.job-period'));
            if (period) {
                data.jobs.push({
                    company: name,
                    period: period,
                    info: all(card, '.company-info p').map(text),
                    tech: all(card, '.skills-list li').map(text),
                    work: all(card, '.project-list li').map(text),
                    projects: all(card, '.project-title').map(text),
                    searchText: text(card).toLowerCase()
                });
            } else {
                data.sections[name] = all(card, '.project-section').map(function (s) {
                    return { title: text(s.querySelector('.project-title')), detail: text(s.querySelector('.school')) };
                });
            }
        });

        var years = data.jobs
            .map(function (j) { return (j.period.match(/\d{4}/g) || []).map(Number); })
            .reduce(function (a, b) { return a.concat(b); }, []);
        data.firstYear = years.length ? Math.min.apply(null, years) : null;
        data.lastYear = years.length ? Math.max.apply(null, years) : null;

        data.plainText = text(document.querySelector('#about')) + '\n' + text(document.querySelector('#experience'));
        return data;
    }

    // =========================================================================
    // Built-in answers
    // =========================================================================
    function answer(message, r) {
        var ja = /[぀-ヿ一-鿿]/.test(message);
        var q = message.toLowerCase();
        var has = function (re) { return re.test(q); };
        var name = r.about.name || 'AYE KYI PHYU';

        function jobLine(j) { return '・' + j.company + '（' + j.period + '）'; }

        function sectionLines(title) {
            return (r.sections[title] || []).map(function (s) {
                return '・' + s.title + (s.detail ? ' — ' + s.detail : '');
            }).join('\n');
        }

        // --- small talk ---
        if (has(/^(hi|hello|hey|yo)\b|こんにちは|こんばんは|おはよう|はじめまして/)) {
            return ja
                ? 'こんにちは！' + name + ' の履歴書アシスタントです。経歴・スキル・学歴・連絡先など、お気軽にご質問ください。'
                : 'Hello! I am the résumé assistant for ' + name + '. Ask me about experience, skills, education or how to get in touch.';
        }
        if (has(/thank|thanks|ありがとう|助かり/)) {
            return ja ? 'どういたしまして！他にも気になる点があればどうぞ。' : 'You are welcome! Let me know if there is anything else you would like to know.';
        }

        // --- contact ---
        if (has(/contact|e-?mail|reach|hire|連絡|メール|問い合わせ|採用|依頼|オファー/)) {
            var email = r.about.email || '';
            return ja
                ? 'ご連絡はメールでお願いします：' + email + '\nお仕事のご相談も歓迎です。'
                : 'The best way to get in touch is by email: ' + email;
        }

        // --- a specific company ---
        var company = r.jobs.filter(function (j) {
            return companyKeys(j.company).some(function (k) { return q.indexOf(k) !== -1; });
        })[0];
        if (!company && has(/latest|recent|current|last job|最近|直近|最新|現在|今の/)) company = r.jobs[0];
        if (!company && has(/first job|最初/)) company = r.jobs[r.jobs.length - 1];
        if (company) {
            var parts = [company.company + '（' + company.period + '）'];
            if (company.info.length) parts.push(company.info.join('\n'));
            if (company.projects.length) parts.push((ja ? '主な案件：' : 'Projects: ') + company.projects.join('、'));
            parts.push((ja ? '使用技術：' : 'Tech: ') + company.tech.slice(0, 10).join('、'));
            parts.push((ja ? '主な業務：\n' : 'Main work:\n') + company.work.slice(0, 5).map(function (w) { return '・' + w; }).join('\n'));
            return parts.join('\n');
        }

        // --- a specific technology ---
        var tech = findTech(q, r);
        if (tech) {
            var used = r.jobs.filter(function (j) { return j.searchText.indexOf(tech.toLowerCase()) !== -1; });
            if (used.length) {
                return (ja
                    ? tech + ' は以下の ' + used.length + ' 社で使用経験があります。\n'
                    : name + ' has used ' + tech + ' at ' + used.length + ' compan' + (used.length > 1 ? 'ies' : 'y') + ':\n') +
                    used.map(jobLine).join('\n');
            }
            return ja
                ? tech + ' はスキル一覧に含まれています。詳しい利用実績はメールでお問い合わせください。'
                : tech + ' is listed among the skills. Please get in touch for details on how it was used.';
        }

        // --- years of experience ---
        if (has(/how (many|long)|years|何年|年数|経験年数|どのくらい|どれくらい/) && r.firstYear) {
            var span = r.lastYear - r.firstYear;
            return ja
                ? r.firstYear + '年からWeb開発に携わっており、実務経験は約' + span + '年（' + r.jobs.length + '社）です。'
                : name + ' has been working in web development since ' + r.firstYear + ' — about ' + span + ' years across ' + r.jobs.length + ' companies.';
        }

        // --- education / certifications / spoken languages ---
        if (has(/certif|diploma|licen[sc]e|driv|資格|認定|免許|運転/)) {
            return (ja ? '取得済み資格：\n' : 'Certifications:\n') + sectionLines('取得済み資格');
        }
        if (has(/educat|universit|degree|school|college|graduat|学歴|大学|学校|卒業|専攻/)) {
            return (ja ? '学歴：\n' : 'Education:\n') + sectionLines('大学') + '\n' + sectionLines('学歴');
        }
        if (has(/japanese|english|jlpt|speak|spoken|日本語|英語|語学|言語|話せ/)) {
            return (ja ? '言語スキル：\n' : 'Languages:\n') + sectionLines('言語スキル');
        }

        // --- skills ---
        if (has(/skill|stack|tech|framework|tool|スキル|技術|得意|できる|フレームワーク|使え/)) {
            return (ja ? '主なスキル：\n' : 'Main skills:\n') + r.skills.join('、') +
                (ja ? '\n\n「React」「Python」のように技術名を送ると、使用した会社をお答えします。' : '\n\nSend a technology name (e.g. "React") to see where it was used.');
        }

        // --- work history ---
        if (has(/experience|career|work|job|compan|history|background|経歴|職歴|経験|会社|仕事|キャリア|実績/)) {
            return (ja ? '職歴（新しい順）：\n' : 'Work history (newest first):\n') + r.jobs.map(jobLine).join('\n') +
                (ja ? '\n\n会社名を送ると詳細をお答えします。' : '\n\nSend a company name for details.');
        }

        // --- services ---
        if (has(/service|offer|サービス|対応|依頼でき/)) {
            return (ja ? '対応可能な領域：\n' : 'Services:\n') + r.services.join('、');
        }

        // --- profile ---
        if (has(/where|location|based|live|address|どこ|住|所在|拠点|東京/)) {
            return ja ? '拠点は ' + (r.about.address || '') + ' です。' : name + ' is based in ' + (r.about.address || '') + '.';
        }
        if (has(/who|name|about|introduc|summary|誰|名前|自己紹介|プロフィール|どんな人|紹介/)) {
            return ja
                ? name + ' は' + (r.about.address || '') + '在住のフルスタックエンジニアです。' + r.firstYear + '年から' + r.jobs.length + '社でWeb開発に携わり、React・Python を中心にフロントエンドからバックエンドまで担当しています。'
                : name + ' is a full-stack engineer based in ' + (r.about.address || '') + ', working in web development since ' + r.firstYear + ' across ' + r.jobs.length + ' companies, mainly with React and Python.';
        }

        // --- fallback ---
        return ja
            ? 'すみません、その質問にはこの履歴書の情報からはお答えできません。\n「経歴」「スキル」「学歴」「資格」「連絡先」や、技術名・会社名でお試しください。'
            : 'Sorry, I can only answer from what is on this résumé.\nTry "experience", "skills", "education", "certifications", "contact", or a technology or company name.';
    }

    // Words from a company name that identify it ("株式会社キャムテック" -> "キャムテック")
    function companyKeys(company) {
        return company
            .replace(/株式会社|co\.?,?\s*ltd\.?|inc\.?|英文|[()（）:：,.]/gi, ' ')
            .toLowerCase()
            .split(/\s+/)
            .filter(function (w) { return w.length >= 4; });
    }

    // Technology mentioned in the question, if any
    function findTech(q, r) {
        var candidates = r.skills.slice();
        r.jobs.forEach(function (j) {
            j.tech.forEach(function (t) {
                t.split(/[\/,、]/).forEach(function (part) {
                    part = part.trim();
                    if (part && candidates.indexOf(part) === -1) candidates.push(part);
                });
            });
        });
        // longest first so "Next.js" wins over "JS"
        candidates.sort(function (a, b) { return b.length - a.length; });

        for (var i = 0; i < candidates.length; i++) {
            var c = candidates[i].toLowerCase();
            if (c.length < 2) continue;
            var bare = c.replace(/\.js$/, '');
            var re = new RegExp('(^|[^a-z0-9])(' + escapeRe(c) + (bare !== c && bare.length > 2 ? '|' + escapeRe(bare) : '') + ')($|[^a-z0-9])');
            if (re.test(q)) return candidates[i];
        }
        return null;
    }

    function escapeRe(s) {
        return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }
})();
