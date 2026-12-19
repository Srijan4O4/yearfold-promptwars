const byId = id => document.getElementById(id);

async function readText(file) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
  } catch {
    throw new Error('Could not read ' + file.name + ' as UTF-8 text.');
  }
}

export function setupImport(ingest, onImport) {
  let files = [];
  let generation = 0;
  byId('add-dialog').addEventListener('close', () => {
    generation++;
    byId('import-button').disabled = false;
  });

  function displayFiles() {
    byId('selected-files').textContent = files.length ? files.map(file => file.name).join(', ') : '';
  }

  byId('files').addEventListener('change', event => { files = Array.from(event.target.files); displayFiles(); });
  const dropzone = byId('dropzone');
  dropzone.addEventListener('dragover', event => { event.preventDefault(); dropzone.classList.add('dragging'); });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragging'));
  dropzone.addEventListener('drop', event => {
    event.preventDefault();
    dropzone.classList.remove('dragging');
    files = Array.from(event.dataTransfer.files);
    displayFiles();
  });

  byId('add-form').addEventListener('submit', async event => {
    event.preventDefault();
    const token = ++generation;
    const input = byId('paste').value.trim();
    const useGemini = byId('import-gemini').checked;
    const errorBox = byId('add-error');
    const submit = byId('import-button');
    errorBox.hidden = true;
    submit.disabled = true;
    try {
      if (!files.length && !input) throw new Error('Choose a file or paste some notes.');
      if (files.length + Number(Boolean(input)) > 8) throw new Error('Import at most eight files or pasted sources at a time.');
      if (files.some(file => file.size > 750 * 1024)) throw new Error('Each file must be 750 KB or less.');
      const sources = await Promise.all(files.map(async file => ({
        name: file.name, content: await readText(file),
      })));
      if (input) sources.push({ name: 'Pasted notes.txt', content: input });
      if (!byId('add-dialog').open || token !== generation) return;
      const batch = await ingest(sources);
      if (!byId('add-dialog').open || token !== generation) return;
      const problems = batch.errors.map(item => item.name + ': ' + item.message).join(' ');
      if (!batch.records.length) throw new Error(problems || 'No records were imported.');
      onImport(batch.records, useGemini, problems);
      files = [];
      byId('add-form').reset();
      displayFiles();
      byId('add-dialog').close();
    } catch (error) {
      if (token !== generation) return;
      errorBox.textContent = error.message;
      errorBox.hidden = false;
    } finally {
      if (token === generation) submit.disabled = false;
    }
  });

  return function openImport(configured, enabled) {
    byId('add-error').hidden = true;
    byId('import-gemini').checked = enabled && configured;
    byId('import-gemini').disabled = !configured;
    byId('import-gemini-hint').textContent = configured
      ? 'This enables Gemini review and Q&A for My data. Selected records, including records marked private for sharing, may be sent to Google.'
      : 'Set GEMINI_API_KEY on the server to enable Gemini. Imports use local evidence mode by default.';
    byId('add-dialog').showModal();
  };
}
