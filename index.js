const ctx = () => SillyTavern.getContext();
const el = id => document.getElementById(id);
function pages(text) {
    const result = [];
    for (let line of text.trim().split(/\n\s*\n/)) {
        while (line.length > 320) {
            const prefix = line.slice(0, 320);
            const end = Math.max(prefix.lastIndexOf('. '), prefix.lastIndexOf('? '), prefix.lastIndexOf('! '));
            let cut = end > 110 ? end + 1 : prefix.lastIndexOf(' ') > 110 ? prefix.lastIndexOf(' ') : 320;
            if (/[\uD800-\uDBFF]/.test(line[cut-1])) cut--;
            result.push(line.slice(0, cut));
            line = line.slice(cut).trimStart();
        }
        if (line) result.push(line);
    }
    return result;
}
// Pair delimiters before pagination. Unmatched tokens remain ordinary text.
function storyRuns(source) {
    const marks = new Map(), stack = [];
    const styles = { '*':'action', '**':'bold', '***':'bold action', '_':'action',
        '"':'speech', '\u201c':'speech', '\u300c':'speech', '(':'thought' };
    const ends = { '\u201c':'\u201d', '\u300c':'\u300d', '(' : ')' };
    for (const match of source.matchAll(/\\[\\*"()_\u201c\u201d\u300c\u300d]|\*{1,3}|[_"()\u201c\u201d\u300c\u300d]/gu)) {
        const token = match[0], i = match.index;
        if (token.startsWith('\\')) {
            marks.set(i, { length:1 });
            continue;
        }
        const before = source[i-1] || '', after = source[i+token.length] || '';
        if (token === '_' && /\w/.test(before) && /\w/.test(after)) continue;
        const top = stack.at(-1);
        if (top?.end === token && /\S/.test(before) && i > top.index + top.length) {
            stack.pop();
            const keep = ['speech','thought'].includes(top.style);
            marks.set(top.index, { ...top, keep });
            marks.set(i, { length:token.length, close:true, keep });
        } else if (styles[token] && /\S/.test(after) && top?.end !== token) {
            stack.push({ index:i, length:token.length, style:styles[token], end:ends[token] || token });
        }
    }
    const runs = [], active = [];
    let start = 0;
    function add(end) {
        if (end > start) runs.push({ text:source.slice(start,end), style:active.join(' ') });
        start = end;
    }
    for (const i of [...marks.keys()].sort((a,b)=>a-b)) {
        const mark = marks.get(i);
        add(i);
        if (mark.style) active.push(mark.style);
        if (mark.keep) add(i + mark.length);
        else start += mark.length;
        if (mark.close) active.pop();
    }
    add(source.length);
    return runs;
}
function formattedPages(source, enabled) {
    const runs = enabled ? storyRuns(source) : [{ text:source, style:'' }];
    const visible = runs.map(r=>r.text).join('');
    let cursor = 0, offset = 0, index = 0;
    return pages(visible).map(page => {
        const begin = visible.indexOf(page, cursor);
        cursor = begin + page.length;
        const result = [];
        while (index < runs.length && offset < cursor) {
            const run = runs[index], end = offset + run.text.length;
            if (end > begin) result.push({ style:run.style, text:run.text.slice(Math.max(0,begin-offset), cursor-offset) });
            if (end > cursor) break;
            offset = end;
            index++;
        }
        return result;
    });
}
function dialogueText(c, message, index) {
    if (!message) return '';
    let text = message.extra?.display_text ?? message.mes ?? '';
    function removePrivateBlocks(value) {
        return value
             // Only suppress menus with explicit markers. Keep ordinary numbered story text.
            .replace(/<(choices|reply_choices|suggested_replies)>[\s\S]*?(?:<\/\1>|$)/gi, '')
            .replace(/\[choices\][\s\S]*?\[\/choices\]/gi, '')
            .replace(/^[ \t]*(?:\*\*)?(?:choices|reply options|suggested replies|choose your response|what do you do)[?:]?(?:\*\*)?[ \t]*(?:\r?\n[ \t]*(?:\r?\n[ \t]*)?(?:[-*+]|\d+[.)]|[A-Z][.)])[ \t]+[^\r\n]+){2,}/gim, '')
            .replace(/^[ \t]*<\|choice(?:_name)?_?\d+\|>[^\r\n<]*(?=\r?$|\n|<br\s*\/?>)/gim, '')
            .replace(/^[ \t]*\[[ \t]*style[ \t]*:[^\]\r\n]*\][ \t]*(?=\r?$|\n|<br\s*\/?>)/gim, '')
            .replace(/<(think|thinking|reasoning|analysis|system|system_prompt|generation_prompt|instructions?)(?:\s[^>]*)?>[\s\S]*?(?:<\/\1\s*>|$)/gi, '')
            .replace(/<\|im_start\|>system\b[\s\S]*?(?:<\|im_end\|>|$)/gi, '')
            .replace(/\[INST\][\s\S]*?(?:\[\/INST\]|$)/gi, '');
    }
    text = removePrivateBlocks(text);
    if (!text.trim()) return '';
    // Apply the same prompt bias and display regex rules as native chat.
    const template = document.createElement('template');
    template.innerHTML = c.messageFormatting(text, message.name, false, message.is_user, index);
    function read(node) {
        if (node.nodeType === 3) return node.textContent;
        if (node.nodeType === 1 && node.matches('script,style,template,details:not([open]),[hidden],[aria-hidden="true"],.mes_reasoning,.mes_bias,think,reasoning,analysis,system')) return '';
        if (node.style?.display === 'none' || node.style?.visibility === 'hidden') return '';
        if (node.nodeName === 'BR') return '\n';
        const content = Array.from(node.childNodes, read).join('');
        if (!content) return '';
        if (['EM','I'].includes(node.nodeName)) return '*' + content + '*';
        if (['STRONG','B'].includes(node.nodeName)) return '**' + content + '**';
        if (['P','DIV','LI','BLOCKQUOTE'].includes(node.nodeName)) return content + '\n\n';
        return content;
    }
    const shown = read(template.content).trim();
    return removePrivateBlocks(shown).trim();
}
export function init() {
    if (el('story-panel')) return;
    const settings = ctx().extensionSettings.storyMode ??= { followVN: true };
    const drawer = document.createElement('div');
    drawer.id = 'story-settings';
    drawer.innerHTML = `
      <div class="inline-drawer">
        <div class="inline-drawer-toggle inline-drawer-header">
          <b>Story Mode</b>
          <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
        </div>
        <div class="inline-drawer-content">
          <div class="story-controls">
            <button type="button" class="menu_button menu_button_icon" id="story-launch">Story Mode</button>
            <label class="checkbox_label"><input type="checkbox" id="story-follow"><span>Open with Visual Novel Mode</span></label>
            <h4>Dialogue</h4>
            <label class="checkbox_label"><input id="story-format" type="checkbox"><span>Format speech, actions and thoughts</span></label>
            <label class="story-slider">Text size <output for="story-size"></output>
              <input id="story-size" type="range" min="14" max="32" step="1">
            </label>
            <label class="story-slider">Panel opacity <output for="story-opacity"></output>
              <input id="story-opacity" type="range" min="30" max="100" step="5">
            </label>
            <button type="button" class="menu_button" id="story-restore">Reset appearance</button>
            <div id="story-avatar">
              <h4>Character bundle</h4>
              <input type="file" hidden id="story-stc-file" accept=".stc">
              <div class="story-connection">
                <button class="menu_button" type="button" id="story-stc-import">Import .stc</button>
                <button class="menu_button" type="button" id="story-stc-export" disabled>Export .stc</button>
              </div>
              <small id="story-stc-report" aria-live="polite">Import a new character or export the saved card and sprites.</small>
              <h4>Character sprites</h4>
              <small>Saved for this character in this browser. Select a Mini 1.4 avatar, PNG ZIP or loose PNGs.</small>
              <input type="file" multiple hidden id="story-files" accept=".veadomini,.zip,.png">
              <button class="menu_button" type="button" id="story-import">Import sprite pack</button>
              <div class="story-sprite-status" aria-live="polite"></div>
              <label>Expression <select id="story-pose"></select></label>
              <small id="story-active-pose"></small>
              <label class="checkbox_label"><input id="story-auto" type="checkbox"><span>Detect emotions with the local classifier</span></label>
              <label class="checkbox_label"><input type="checkbox" id="story-animate"><span>Animate blinks and TTS speech</span></label>
              <details><summary>Map emotions to sprites</summary><div class="story-maps" id="story-bindings"></div></details>
              <button class="menu_button" type="button" id="story-remove">Remove saved pack</button>
              <div id="story-bridge">              <h4>veadotube mini</h4>
              <div class="story-connection">
                <label>Local port <input class="text_pole" type="number" min="1" max="65535" value="2424"></label>
                <button type="button" class="menu_button">Connect</button>
              </div>
              <small role="status">Disconnected</small>
              <div class="story-maps"></div></div>
            </div>
          </div>
        </div>
      </div>`;
    el('extensions_settings').append(drawer);
    const check = el('story-follow'), format = el('story-format'), launch = el('story-launch');
    check.checked = settings.followVN;
    format.checked = settings.format !== false;
    format.onchange = () => {
        settings.format = format.checked;
        ctx().saveSettingsDebounced();
        key = null;
        refresh();
    };
    const size = el('story-size'), opacity = el('story-opacity');
    size.value = settings.size ?? 20;
    opacity.value = settings.opacity ?? 85;
    function appearance() {
        el('sheld').style.setProperty('--story-size', size.value + 'px');
        el('sheld').style.setProperty('--story-opacity', opacity.value / 100);
        size.parentElement.querySelector('output').value = size.value + ' px';
        opacity.parentElement.querySelector('output').value = opacity.value + '%';
    }
    function saveAppearance() {
        appearance();
        settings.size = Number(size.value);
        settings.opacity = Number(opacity.value);
        ctx().saveSettingsDebounced();
    }
    size.oninput = opacity.oninput = appearance;
    size.onchange = opacity.onchange = saveAppearance;
    el('story-restore').onclick = () => {
        size.value = 20;
        opacity.value = 85;
        saveAppearance();
    };
    appearance();
    installAvatar(settings, el('story-avatar'));
    const panel = document.createElement('section');
    panel.id = 'story-panel';
    panel.innerHTML = '<header><strong></strong><i aria-hidden="true"></i><small></small><button id="story-exit">Chat</button></header><button id="story-line" aria-live="polite"></button><footer><button id="story-back">Previous</button><span role="status"></span><button id="story-next"></button></footer>';
    el('chat').after(panel);
    const line = el('story-line'), status = panel.querySelector('span');
    let active = false, busy = false;
    let parts = [], page = 0, key;
    function draw() {
        const last = page === parts.length - 1;
        line.scrollTop = 0;
        line.replaceChildren();
        if (!parts.length) line.textContent = busy ? 'Waiting for reply...' : 'No visible dialogue.';
        for (const run of parts[page] || []) {
            const span = document.createElement('span');
            span.className = run.style.split(' ').filter(Boolean).map(s=>'story-'+s).join(' ');
            span.textContent = run.text;
            line.append(span);
        }
        panel.querySelector('small').textContent = parts.length ? (page + 1) + ' / ' + parts.length : '';
        el('story-back').disabled = page === 0;
        el('story-next').textContent = 'Next';
        el('story-next').hidden = last || !parts.length;
        el('story-back').hidden = page === 0;
        panel.querySelector('small').hidden = parts.length < 2;
        panel.querySelector('footer').hidden = !busy && parts.length < 2;
        line.disabled = el('story-next').disabled = !parts.length || busy;
        status.textContent = busy ? 'Waiting for reply...' : '';
    }
    function refresh() {
        if (!active) return;
        const c = ctx();
        const index = c.chat.findLastIndex(x => !x.is_system && x.mes?.trim());
        const m = c.chat[index];
        let shown = '';
        try {
            shown = dialogueText(c, m, index);
        } catch (error) {
            console.warn('Story Mode could not format the message.', error.name);
        }
        const id = JSON.stringify([c.chatId, c.chat.length, m?.name, shown]);
        if (key !== id) {
            key = id;
            page = 0;
            parts = formattedPages(shown, format.checked);
            panel.querySelector('strong').textContent = m?.name || 'Story Mode';
        }
        draw();
    }
    function advance() {
        if (!active || busy || !parts.length) return;
        if (page + 1 < parts.length) {
            page++;
            draw();
        } else {
            el('send_textarea').focus();
        }
    }
    function setActive(enabled) {
        active = enabled;
        document.body.classList.toggle('story-active', active);
        launch.textContent = active ? 'Exit Story Mode' : nativeVN() ? 'Enter Story Mode' : 'Enable Visual Novel Mode + Story Mode';
        key = null;
        refresh();
    }
    function nativeVN() {
        return document.body.classList.contains('waifuMode');
    }
    let previous = nativeVN();
    function syncLayout() {
        previous = nativeVN();
        setActive(previous && (active || settings.followVN));
    }
    check.onchange = () => {
        settings.followVN = check.checked;
        ctx().saveSettingsDebounced();
        if (check.checked) syncLayout();
    };
    new MutationObserver(() => {
        if (previous !== nativeVN()) syncLayout();
    }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    launch.onclick = () => {
        if (active) return setActive(false);
        if (!nativeVN()) el('waifuMode')?.click();
        setActive(nativeVN());
    };
    el('story-exit').onclick = () => setActive(false);
    line.onclick = el('story-next').onclick = advance;
    el('story-back').onclick = () => { page = Math.max(0, page - 1); draw(); };
    const { eventSource, eventTypes } = ctx();
    const on = (name, fn) => eventSource.on(eventTypes[name], fn);
    on('APP_READY', syncLayout);
    syncLayout();
    on('GENERATION_STARTED', type => {
        if (type === 'quiet') return;
        busy = true;
        if (active) draw();
    });
    for (const name of ['GENERATION_STOPPED', 'GENERATION_ENDED']) on(name, () => { busy = false; refresh(); });
    on('CHAT_CHANGED', () => { key = null; refresh(); });
    for (const name of ['MESSAGE_SENT','MESSAGE_RECEIVED','MESSAGE_EDITED','MESSAGE_DELETED','MESSAGE_SWIPED','MESSAGE_UPDATED','CHARACTER_MESSAGE_RENDERED']) on(name, refresh);
}





const standard = ['neutral','joy','anger','sadness','embarrassment'];
function canonical(name) {
    const key = name.trim().toLowerCase();
    const aliases = new Map([['happy','joy'],['mad','anger'],['angry','anger'],['sad','sadness'],['shy','embarrassment']]);
    return aliases.get(key) || key;
}
async function readSpritePack(files) {
    const limit = 192 * 1024 * 1024;
    if (!files.length || files.reduce((n,f)=>n+f.size,0)>limit) throw Error('Select up to 192 MiB.');
    let items, mini = false;
    if (files.length === 1 && /\.(zip|veadomini)$/i.test(files[0].name)) {
        if (!window.JSZip) await import('/lib/jszip.min.js');
        const zip = await window.JSZip.loadAsync(files[0]);
        mini = Object.keys(zip.files).some(n=>/(^|\/)veadomini\.yaml$/i.test(n));
        if (/\.veadomini$/i.test(files[0].name) && !mini) throw Error('Expected a Mini 1.4 avatar. Try exporting PNG frames.');
        items = Object.values(zip.files).filter(f=>!f.dir && /\.png$/i.test(f.name) && !/(^|\/)(?:__MACOSX|\.)/.test(f.name))
            .map(f=>({name:f.name,size:f._data.uncompressedSize,read:()=>f.async('uint8array')}));
    } else {
        items = files.map(f=>({name:f.name,size:f.size,read:async()=>new Uint8Array(await f.arrayBuffer())}));
    }
    if (!items.length || items.length>100 || items.reduce((n,f)=>n+f.size,0)>limit) throw Error('Use 1–100 PNGs up to 192 MiB expanded.');
    const groups = new Map();
    let pixels=0;
    for (const item of items) {
        const path = item.name.split('/'), file = path.pop();
        if (!/\.png$/i.test(file)) throw Error('Select PNG files or one archive.');
        const stem = file.slice(0,-4);
        const slot = ['closed','open','closed_blink','open_blink'].indexOf(stem.toLowerCase());
        let label, index;
        if (slot>=0 && path.length) {
            label = path.pop();
            index = slot;
        } else {
            const match = stem.match(/^(.+?)(?:[-_. ]([1-4])|([1-4])-0000)$/);
            label = match?.[1] || stem;
            index = Number(match?.[2] || match?.[3] || 1)-1;
        }
        const key = canonical(label);
        if (!key || key.length>120) throw Error('Invalid sprite name.');
        if (!groups.has(key)) groups.set(key,{name:key,frames:[]});
        const row = groups.get(key);
        if (row.frames[index]) throw Error('Duplicate frame for '+key+'. Check PNG names.');
        if (item.size>32*1024*1024) throw Error('Individual PNGs must be under 32 MiB.');
        const bytes = await item.read();
        if (bytes.length<33 || bytes.length!==item.size || [137,80,78,71,13,10,26,10].some((v,i)=>bytes[i]!==v)) throw Error('Invalid PNG: '+file);
        const view = new DataView(bytes.buffer,bytes.byteOffset,bytes.length);
        const width=view.getUint32(16), height=view.getUint32(20);
        pixels+=width*height;
        if (width>8192 || height>8192 || pixels>180000000) throw Error('Sprite resolution too large.');
        const blob = new Blob([bytes],{type:'image/png'});
        const bitmap = await createImageBitmap(blob);
        bitmap.close();
        row.frames[index]=blob;
    }
    const rows=Array.from(groups.values()).sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true}));
    // This user's Chain avatar uses numbered states in a verified order.
    if (mini && /^ChainProtagonist\.veadomini$/i.test(files[0].name) && rows.length===5 && rows.every((r,i)=>r.name==='state'+(i+1))) {
        rows.forEach((r,i)=>{r.name=standard[i];});
    }
    for (const r of rows) {
        if (!r.frames[0]) throw Error('Missing idle frame for '+r.name);
    }
    if (rows.length>40) throw Error('Maximum 40 expressions per character.');
    return {rows, name:files.length===1 ? files[0].name : files.length+' PNGs', manual:'', mapping:[]};
}
function spriteStore(key, pack) {
    return new Promise((resolve,reject)=>{
        const req = indexedDB.open('StoryModeSprites',1);
        req.onupgradeneeded=()=>req.result.createObjectStore('packs');
        req.onerror=()=>reject(req.error);
        req.onsuccess=()=>{
            const db=req.result;
            const tx=db.transaction('packs',pack===undefined?'readonly':'readwrite');
            const store=tx.objectStore('packs');
            const op=pack===undefined?store.get(key):pack===null?store.delete(key):store.put(pack,key);
            tx.oncomplete=()=>{db.close(); resolve(op.result);};
            tx.onabort=()=>{db.close(); reject(tx.error);};
        };
    });
}
function installAvatar(settings, box) {
    const emotions=standard;
    const enabled=el('story-animate'), port=box.querySelector('input[type=number]');
    const button=box.querySelector('#story-bridge .story-connection button'), status=box.querySelector('[role=status]');
    const maps=box.querySelector('#story-bridge .story-maps'), hint=box.querySelector('.story-sprite-status');
    const save=()=>ctx().saveSettingsDebounced();
    const picker=el('story-files'), select=el('story-pose'), mapping=el('story-bindings'), auto=el('story-auto');
    const stage=document.createElement('div');
    stage.id='story-stage';
    document.body.insertBefore(stage,el('sheld'));
    if (!settings.library) {
        settings.library=Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
        save();
    }
    function characterKey() {
        const c=ctx(), avatar=c.characters?.[c.characterId]?.avatar;
        return !c.groupId && avatar ? settings.library+'/'+avatar : '';
    }
    port.value=settings.port || 2424;
    enabled.checked=settings.animate ?? true;
    auto.checked=!!settings.auto;
    settings.states ??= {};
    let socket, states=[], last='', timer, nextBlink=0, blinkUntil=0;
    let key='', pack, current, frames=[], emotion='', revision=0, request=0, cached='', importing=false;
    let detected='neutral';
    function clearFrames() {
        stage.replaceChildren();
        frames.forEach(img=>URL.revokeObjectURL(img.src));
        frames=[];
        current=null;
        document.body.classList.remove('story-has-avatar');
    }
    function pose() {
        if (!pack) return;
        const rows=pack.rows;
        const mapped = name=>pack.mapping.find(pair=>pair[0]===name)?.[1] || name;
        const row=rows.find(r=>r.name===(pack.manual || mapped(detected))) || rows.find(r=>r.name===mapped('neutral')) || rows[0];
        emotion=pack.mapping.find(pair=>pair[1]===row.name)?.[0] || row.name;
        if (row!==current) {
            clearFrames();
            current=row;
            frames=row.frames.map(blob=>{
                const img=new Image();
                img.alt='';
                img.hidden=true;
                img.src=URL.createObjectURL(blob);
                stage.append(img);
                return img;
            });
            document.body.classList.add('story-has-avatar');
            nextBlink=performance.now()+2600;
        }
        el('story-active-pose').textContent='Showing '+row.name+' · '+frames.filter(Boolean).length+' frame(s)';
        tick();
    }
    function tick() {
        if (!current || !document.body.classList.contains('story-active') || characterKey()!==key) return;
        const state=states.find(s=>s.id===settings.states[emotion]);
        if (state && socket?.readyState===1 && last!==state.id) {
            send({event:'set',state:state.id});
            last=state.id;
        }
        const now=performance.now();
        if (now>=nextBlink) { blinkUntil=now+160; nextBlink=now+2400+Math.random()*3400; }
        const audio=el('tts_audio');
        const talk=enabled.checked && audio && !audio.paused && !audio.ended && !audio.muted && audio.volume>0 && Math.floor(audio.currentTime*8)%2===0;
        const blink=enabled.checked && now<blinkUntil;
        const visible=frames[(blink?2:0)+(talk?1:0)] || frames[talk?1:0] || frames[0];
        frames.forEach(img=>{if (img.hidden!==(img!==visible)) img.hidden=img!==visible;});
    }
    function update() {
        clearInterval(timer);
        if (pack) {tick(); timer=setInterval(tick,80);}
    }
    function send(payload) {
        socket.send('nodes:'+JSON.stringify({event:'payload',type:'stateEvents',id:'mini',payload}));
    }
    async function classify() {
        if (!pack || pack.manual || !auto.checked || !document.body.classList.contains('story-active')) return;
        const c=ctx(), index=c.chat.findLastIndex(m=>!m.is_user && !m.is_system && m.mes?.trim());
        const message=c.chat[index];
        if (!message) { detected='neutral'; cached=''; request++; pose(); return; }
        const text=dialogueText(c,message,index).slice(-2000);
        if (!text || cached===text) return;
        cached=text;
        const id=++request;
        try {
            const res=await fetch('/api/extra/classify',{method:'POST',headers:c.getRequestHeaders(),body:JSON.stringify({text})});
            if (!res.ok) throw Error();
            const label=(await res.json()).classification[0].label;
            if (id!==request || characterKey()!==key) return;
            detected=label;
            pose();
        } catch {
            if (id!==request) return;
            cached='';
            detected='neutral';
            pose();
            hint.textContent='Local classification unavailable. Select a pose manually.';
        }
    }
    async function persist() {
        try {await spriteStore(key,pack);} catch {hint.textContent='Could not save changes in this browser.';}
    }
    function render() {
        clearFrames();
        request++; cached=''; detected='neutral'; last='';
        exportBtn.disabled=pending || !pack;
        picker.disabled=!key || importing;
        el('story-import').disabled=picker.disabled;
        select.disabled=auto.disabled=el('story-remove').disabled=!pack;
        select.replaceChildren(new Option('Follow emotion',''));
        mapping.replaceChildren();
        hint.textContent=!key?'Open a solo character chat first.':pack?pack.name+' · '+pack.rows.length+' expressions':'No sprite pack for this character.';
        el('story-active-pose').textContent='';
        if (pack) {
            for (const row of pack.rows) select.add(new Option(row.name,row.name));
            select.value=pack.manual;
            for (const name of standard) {
                const label=document.createElement('label'), menu=document.createElement('select');
                label.textContent=name;
                menu.add(new Option('Use matching name', ''));
                for (const row of pack.rows) menu.add(new Option(row.name,row.name));
                menu.value=pack.mapping.find(p=>p[0]===name)?.[1] || '';
                menu.onchange=()=>{
                    pack.mapping=pack.mapping.filter(p=>p[0]!==name);
                    if(menu.value) pack.mapping.push([name,menu.value]);
                    pose(); persist();
                };
                label.append(menu);mapping.append(label);
            }
            pose(); classify();
        }
        update();
    }
    async function load() {
        const id=++revision;
        key=characterKey();
        pack=null; importing=false;
        render();
        if (!key) return;
        try {
            const data=await spriteStore(key);
            if (id===revision) {pack=data;render();}
        } catch {if(id===revision) hint.textContent='Browser sprite storage unavailable.';}
    }
    const bundle=el('story-stc-file'), importBtn=el('story-stc-import'), exportBtn=el('story-stc-export'), report=el('story-stc-report');
    let pending=false;
    function bundleBusy(value){
        pending=value;
        importBtn.disabled=value;
        exportBtn.disabled=value || !pack;
    }
    importBtn.onclick=()=>bundle.click();
    bundle.onchange=async()=>{
        const file=bundle.files[0]; bundle.value='';
        if(!file || pending) return;
        bundleBusy(true);
        report.textContent='Validating character and sprites...';
        let created='';
        try {
            const data=await readSTC(file);
            if(!confirm('Import '+data.name+' as a new SillyTavern character with '+data.pack.rows.length+' expressions? Only import cards you trust.')){
                report.textContent='Import cancelled.';return;
            }
            const c=ctx(), form=new FormData();
            form.append('avatar',data.card,'character.png');
            form.append('file_type','png');
            form.append('user_name',c.name1);
            const res=await fetch('/api/characters/import',{method:'POST',headers:c.getRequestHeaders({omitContentType:true}),body:form});
            if(!res.ok) throw Error('SillyTavern rejected the card ('+res.status+').');
            const result=await res.json();
            if(result.error || !result.file_name) throw Error('The server did not return a character filename.');
            created=result.file_name+'.png';
            await spriteStore(settings.library+'/'+created,data.pack);
            await c.getCharacters();
            const index=ctx().characters.findIndex(ch=>ch.avatar===created);
            if(index<0) throw Error('Refresh the character list.');
            await ctx().selectCharacterById(index);
            if(characterKey()===settings.library+'/'+created) await load();
            report.textContent='Imported '+data.name+'.'+(characterKey()===settings.library+'/'+created?'':' Open the new character to see the sprites.');
        } catch(e) {
            report.textContent=(created?'Card created as '+created+'. Check its saved sprites before retrying. ':'Import failed. ')+e.message;
        } finally {bundleBusy(false);}
    };
    exportBtn.onclick=async()=>{
        if(!pack||pending||key!==characterKey()) return;
        const c=ctx(), avatar=c.characters[c.characterId].avatar, snapshot=structuredClone(pack);
        bundleBusy(true);
        report.textContent='Packing saved character and sprites...';
        try {
            const res=await fetch('/api/characters/export',{method:'POST',headers:c.getRequestHeaders(),body:JSON.stringify({avatar_url:avatar,format:'png'})});
            if(!res.ok) throw Error('Could not export the saved card ('+res.status+').');
            const bytes=await writeSTC(await res.blob(),snapshot);
            const a=document.createElement('a');
            a.href=URL.createObjectURL(new Blob([bytes],{type:'application/zip'}));
            a.download=avatar.replace(/\.png$/i,'')+'.stc';
            document.body.append(a);a.click();a.remove();
            setTimeout(()=>URL.revokeObjectURL(a.href),60000);
            report.textContent='Prepared '+a.download+' for download.';
        } catch(e){report.textContent='Export failed. '+e.message;}
        finally{bundleBusy(false);}
    };
    el('story-import').onclick=()=>picker.click();
    picker.onchange=async()=>{
        const files=Array.from(picker.files); picker.value='';
        if (!key || !files.length || importing || key!==characterKey()) return;
        if (pack && !confirm('Replace the saved sprite pack for this character?')) return;
        const id=++revision, destination=key;
        importing=true; picker.disabled=el('story-import').disabled=true;
        hint.textContent='Checking sprite frames…';
        try {
            const data=await readSpritePack(files);
            if (id!==revision || destination!==characterKey()) return;
            await spriteStore(destination,data);
            if (id===revision) {pack=data;render();}
        } catch (err) {
            if(id===revision) hint.textContent='Import failed. '+err.message;
        } finally {
            if (id===revision) importing=picker.disabled=el('story-import').disabled=false;
        }
    };
    select.onchange=()=>{
        pack.manual=select.value; request++; cached='';
        pose(); persist(); classify();
    };
    enabled.onchange=()=>{settings.animate=enabled.checked;save();tick();};
    auto.onchange=()=>{
        settings.auto=auto.checked; save(); request++;cached='';detected='neutral';pose();classify();
    };
    el('story-remove').onclick=async()=>{
        if (!pack || !confirm('Remove this character’s saved pack from this browser?')) return;
        const id=++revision;
        try {await spriteStore(key,null);if(id===revision){pack=null;render();}}
        catch {hint.textContent='Could not remove pack.';}
    };
    const c=ctx();
    for(const event of ['CHAT_CHANGED','APP_READY']) c.eventSource.on(c.eventTypes[event],load);
    for(const event of ['GENERATION_ENDED','MESSAGE_EDITED','MESSAGE_SWIPED','MESSAGE_DELETED','CHARACTER_MESSAGE_RENDERED']) {
        c.eventSource.on(c.eventTypes[event],()=>{setTimeout(classify,150);});
    }
    let active=false;
    new MutationObserver(()=>{
        const next=document.body.classList.contains('story-active');
        if(next!==active){active=next;tick();if(next)classify();}
    }).observe(document.body,{attributes:true,attributeFilter:['class']});
    load();
    function renderMaps() {
        maps.replaceChildren();
        for (const [i, emotion] of emotions.entries()) {
            const row = document.createElement('label');
            row.textContent = emotion;
            const select = document.createElement('select');
            select.add(new Option('No change',''));
            for (const s of states) select.add(new Option(s.name || s.id,s.id));
            const labels = [emotion, ['neutral','happy','mad','sad','shy'][i], 'state'+(i+1), '#'+(i+1)];
            const found = states.find(s => labels.includes((s.name || s.id).toLowerCase()));
            settings.states[emotion] ??= found?.id || '';
            select.value = settings.states[emotion];
            select.onchange = () => { settings.states[emotion] = select.value; last = ''; save(); tick(); };
            row.append(select);
            maps.append(row);
        }
        save();
        last = '';
        tick();
    }
    button.onclick = () => {
        if (socket) { socket.close(); return; }
        if (!port.value || !port.checkValidity()) { status.textContent = 'Enter a valid local port.'; return; }
        settings.port = port.value;
        save();
        try {
            socket = new WebSocket('ws://127.0.0.1:' + Number(port.value) + '/?n=Story%20Mode');
        } catch { status.textContent = 'Connection blocked. Check browser permissions.'; return; }
        const ws = socket;
        port.disabled = true;
        button.textContent = 'Disconnect';
        status.textContent = 'Connecting...';
        ws.onopen = () => {
            status.textContent = 'Requesting avatar states...';
            send({event:'list'});
        };
        ws.onmessage = async e => {
            const text = typeof e.data === 'string' ? e.data : await e.data.text();
            if (ws !== socket || !text.startsWith('nodes:')) return;
            let msg;
            try { msg = JSON.parse(text.slice(6)); } catch { return; }
            if (msg.type !== 'stateEvents' || msg.id !== 'mini' || !Array.isArray(msg.payload?.states)) return;
            states = msg.payload.states.filter(s => typeof s?.id === 'string' && (!s.name || typeof s.name === 'string'));
            status.textContent = 'Connected. Check the state mappings below.';
            renderMaps();
            update();
        };
        ws.onclose = () => {
            if (ws !== socket) return;
            socket = null;
            states = [];
            maps.replaceChildren();
            port.disabled = false;
            button.textContent = 'Connect';
            status.textContent = 'Disconnected. Check the mini server and port.';
            update();
        };
    };
    update();
}



// STC v1: the card PNG is the single source of character metadata.
async function stcLibrary() {
    if (!window.JSZip) await import('/lib/jszip.min.js');
    return window.JSZip;
}
function stcCardName(bytes) {
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.length);
    const invalid=()=>{throw Error('Expected a SillyTavern PNG character card.');};
    if (bytes.length<33 || view.getUint32(0)!==0x89504e47 || view.getUint32(4)!==0x0d0a1a0a) invalid();
    let name='';
    for(let p=8;p+12<=bytes.length;){
        const n=view.getUint32(p), end=p+8+n;
        if(end+4>bytes.length) invalid();
        if(view.getUint32(p+4)===0x74455874){
            const str=new TextDecoder().decode(bytes.subarray(p+8,end));
            if(/^(chara|ccv3)\0/i.test(str)){
                const raw=atob(str.slice(str.indexOf('\0')+1));
                const card=JSON.parse(new TextDecoder().decode(Uint8Array.from(raw,ch=>ch.charCodeAt(0))));
                name=card?.data?.name || card?.name;
                if(typeof name!=='string' || !name.trim()) invalid();
                if(/^ccv3/i.test(str)) break;
            }
        }
        p=end+4;
    }
    return name || invalid();
}
async function writeSTC(card,pack) {
    const Zip=await stcLibrary(), zip=new Zip();
    const bytes=new Uint8Array(await card.arrayBuffer());
    const name=stcCardName(bytes);
    if(bytes.length>32*1024*1024) throw Error('Character card exceeds 32 MiB.');
    zip.file('character.png',bytes);
    const expressions=[];
    for(const [i,row] of pack.rows.entries()){
        const frames=[];
        for(let slot=0;slot<4;slot++){
            const blob=row.frames[slot];
            const path=blob?'sprites/'+i+'/'+slot+'.png':null;
            frames.push(path);
            if(blob) zip.file(path,new Uint8Array(await blob.arrayBuffer()));
        }
        expressions.push({name:row.name,frames});
    }
    zip.file('storymode.json',JSON.stringify({format:'storymode-character',version:1,name,card:'character.png',
        expressions,mapping:pack.mapping,manual:pack.manual},null,2));
    return zip.generateAsync({type:'uint8array',compression:'STORE'});
}
async function readSTC(file) {
    if(file.size>226*1024*1024) throw Error('Bundle exceeds 226 MiB.');
    const Zip=await stcLibrary(), zip=await Zip.loadAsync(file);
    let total=0;
    function entry(path,max){
        const f=zip.file(path), size=f?._data?.uncompressedSize;
        if(!Number.isSafeInteger(size)||size<1||size>max||f.unsafeOriginalName && f.unsafeOriginalName!==path)
            throw Error('Missing or invalid bundle entry: '+path);
        return f;
    }
    const info=JSON.parse(await entry('storymode.json',131072).async('string'));
    if(info.format!=='storymode-character'||info.version!==1||info.card!=='character.png') throw Error('Unsupported STC format or version.');
    if(!Array.isArray(info.expressions)||!info.expressions.length||info.expressions.length>40) throw Error('Invalid expression count.');
    const card=await entry('character.png',32*1024*1024).async('uint8array');
    const name=stcCardName(card);
    if(name!==info.name) throw Error('Character name does not match the card.');
    const names=new Set(), files=[];
    for(const [i,row] of info.expressions.entries()){
        if(typeof row.name!=='string'||!row.name.trim()||row.name.length>120||names.has(row.name)||
            !Array.isArray(row.frames)||row.frames.length!==4||!row.frames[0]) throw Error('Invalid expression or missing idle frame.');
        names.add(row.name);
        for(const [slot,path] of row.frames.entries()){
            if(path===null) continue;
            if(path!=='sprites/'+i+'/'+slot+'.png') throw Error('Unexpected frame path.');
            const f=entry(path,32*1024*1024);
            total+=f._data.uncompressedSize;
            if(total>192*1024*1024 || files.length>=100) throw Error('Too many frames or sprite data exceeds 192 MiB.');
            files.push(new File([await f.async('uint8array')],'pose'+String(i).padStart(3,'0')+'-'+(slot+1)+'.png',{type:'image/png'}));
        }
    }
    if(!Array.isArray(info.mapping)||info.mapping.length>5||info.mapping.some(p=>!Array.isArray(p)||p.length!==2||!standard.includes(p[0])||!names.has(p[1]))||
        (info.manual!==''&&!names.has(info.manual))) throw Error('Invalid expression mapping.');
    const pack=await readSpritePack(files);
    for(const row of pack.rows) row.name=info.expressions[Number(row.name.slice(4))].name;
    return {name,card:new Blob([card],{type:'image/png'}),pack:{...pack,name:file.name,mapping:info.mapping,manual:info.manual}};
}

