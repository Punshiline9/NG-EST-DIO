
/* =====================================================
   NG STUDIO — GESTÃO ADMINISTRATIVA DO PORTFÓLIO
===================================================== */

document.addEventListener('DOMContentLoaded', () => {
    'use strict';

    const STORAGE_KEY = 'portfolios_simulados';
    const DB_NAME = 'NGStudioMediaDB';
    const DB_VERSION = 1;
    const STORE_NAME = 'media';

    const MAX_FILE_SIZE = 100 * 1024 * 1024;
    const MAX_COVER_SIZE = 20 * 1024 * 1024;

    const $ = id => document.getElementById(id);

    const form = $('form-projeto');
    const projectList = $('lista-projetos');
    const coverInput = $('imagem_file');
    const titleInput = $('titulo');
    const categoryInput = $('categoria');
    const descriptionInput = $('descricao');
    const formContainer = $('form-container');

    if (!form || !projectList || !coverInput ||
        !titleInput || !categoryInput || !descriptionInput) {
        console.warn('NG Studio: formulário do portfólio não encontrado.');
        return;
    }

    let editingId = null;
    let databasePromise = null;
    let isSaving = false;
    let renderVersion = 0;

    const objectURLCache = new Map();

    const TYPES = {
        image: {
            label: 'Imagem ou fotografia',
            accept: 'image/jpeg,image/png,image/webp,image/gif',
            extensions: ['jpg', 'jpeg', 'png', 'gif', 'webp'],
            mime: ['image/jpeg', 'image/png', 'image/webp', 'image/gif']
        },
        video: {
            label: 'Vídeo',
            accept: 'video/mp4,video/webm,video/ogg,.mp4,.webm,.ogv,.mov',
            extensions: ['mp4', 'webm', 'ogv', 'mov'],
            mime: ['video/']
        },
        audio: {
            label: 'Áudio',
            accept: 'audio/*',
            extensions: ['mp3', 'wav', 'm4a', 'aac', 'ogg'],
            mime: ['audio/']
        },
        pdf: {
            label: 'Documento PDF',
            accept: '.pdf,application/pdf',
            extensions: ['pdf'],
            mime: ['application/pdf']
        },
        document: {
            label: 'Word ou documento',
            accept: '.doc,.docx,.odt,.rtf,.txt',
            extensions: ['doc', 'docx', 'odt', 'rtf', 'txt'],
            mime: [
                'application/msword',
                'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                'application/vnd.oasis.opendocument.text',
                'application/rtf',
                'text/plain'
            ]
        },
        spreadsheet: {
            label: 'Excel ou planilha',
            accept: '.xls,.xlsx,.csv,.ods',
            extensions: ['xls', 'xlsx', 'csv', 'ods'],
            mime: [
                'application/vnd.ms-excel',
                'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                'application/vnd.oasis.opendocument.spreadsheet',
                'text/csv'
            ]
        }
    };

    /* =====================================================
       FUNÇÕES AUXILIARES
    ===================================================== */

    function readProjects() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (!raw) return [];

            const projects = JSON.parse(raw);
            return Array.isArray(projects) ? projects : [];
        } catch (error) {
            console.error('NG Studio: erro ao ler projetos:', error);
            return [];
        }
    }

    function safe(value = '') {
        return String(value).replace(/[&<>"']/g, char => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;'
        })[char]);
    }

    function uniqueId(prefix = 'item') {
        return prefix + '-' + Date.now() + '-' +
            Math.random().toString(36).slice(2, 9);
    }

    function notify(message) {
        let element = $('ng-admin-toast');

        if (!element) {
            element = document.createElement('div');
            element.id = 'ng-admin-toast';
            element.setAttribute('role', 'status');
            document.body.appendChild(element);
        }

        element.textContent = message;
        element.classList.add('show');

        clearTimeout(notify.timer);

        notify.timer = setTimeout(() => {
            element.classList.remove('show');
        }, 3200);
    }

    function validURL(value) {
        if (!value) return '';

        try {
            const url = new URL(value);

            if (url.protocol === 'https:' || url.protocol === 'http:') {
                return url.href;
            }
        } catch (error) {
            return '';
        }

        return '';
    }

    function fileExtension(fileName) {
        return String(fileName || '').split('.').pop().toLowerCase();
    }

    function getProjectSource(project) {
        if (!project) return '';

        return (
            project.media ||
            project.url ||
            (!project.tipo ? project.imagem || '' : '')
        );
    }

    /* =====================================================
       VALIDAR FICHEIROS
    ===================================================== */

    function fileMatchesType(file, selectedType) {
        if (!file) return false;

        const config = TYPES[selectedType];
        if (!config) return false;

        const extension = fileExtension(file.name);
        const validExtension = config.extensions.includes(extension);

        const validMime = config.mime.some(type => {
            if (type.endsWith('/')) {
                return file.type.startsWith(type);
            }
            return file.type === type;
        });

        return validExtension || validMime;
    }

    function validateFile(file, selectedType) {
        if (!file) return true;

        if (file.size === 0) {
            throw new Error('O ficheiro selecionado está vazio.');
        }

        if (file.size > MAX_FILE_SIZE) {
            throw new Error('O ficheiro ultrapassa o limite de 100 MB.');
        }

        if (!fileMatchesType(file, selectedType)) {
            throw new Error(
                'O formato do ficheiro não corresponde ' +
                'ao tipo de conteúdo selecionado.'
            );
        }

        return true;
    }

    /* =====================================================
       AJUSTAR FORMULÁRIO EXISTENTE
    ===================================================== */

    const coverLabel = form.querySelector('label[for="imagem_file"]');

    if (coverLabel) {
        coverLabel.textContent = 'Imagem de capa ou miniatura (opcional)';
    }

    if (
        categoryInput &&
        !categoryInput.querySelector('option[value="Planilhas"]')
    ) {
        const option = document.createElement('option');
        option.value = 'Planilhas';
        option.textContent = 'Planilhas';
        categoryInput.appendChild(option);
    }

    /* =====================================================
       CRIAR ÁREA MULTIMÉDIA
    ===================================================== */

    let mediaFields = $('portfolio-media-fields');

    if (!mediaFields) {
        mediaFields = document.createElement('div');
        mediaFields.id = 'portfolio-media-fields';

        mediaFields.innerHTML = `
            <div class="portfolio-admin-media-box">

                <div class="portfolio-admin-media-heading">
                    <i class="fas fa-photo-video"></i>
                    <div>
                        <strong>Ficheiro principal do projeto</strong>
                        <p>Escolhe o formato do trabalho e carrega o ficheiro.</p>
                    </div>
                </div>

                <div class="form-row">
                    <div class="input-group">
                        <label for="portfolio-media-type">
                            Tipo de conteúdo
                        </label>

                        <select id="portfolio-media-type">
                            <option value="image">Imagem ou fotografia</option>
                            <option value="video">Vídeo</option>
                            <option value="audio">Áudio</option>
                            <option value="pdf">Documento PDF</option>
                            <option value="document">Word ou documento</option>
                            <option value="spreadsheet">Excel ou planilha</option>
                        </select>
                    </div>

                    <div class="input-group">
                        <label for="portfolio-media-file">
                            Ficheiro principal
                        </label>

                        <input
                            type="file"
                            id="portfolio-media-file"
                            accept="image/*"
                        >

                        <small id="portfolio-media-help">
                            Escolhe uma imagem ou fotografia.
                        </small>
                    </div>
                </div>

                <div class="input-group">
                    <label for="portfolio-media-url">
                        Ou endereço do ficheiro online
                    </label>

                    <input
                        type="url"
                        id="portfolio-media-url"
                        placeholder="https://..."
                    >

                    <small>
                        Podes utilizar esta opção para ficheiros
                        alojados noutro serviço.
                    </small>
                </div>

                <div
                    id="portfolio-media-current"
                    class="portfolio-media-current"
                    aria-live="polite">
                </div>

                <p class="portfolio-admin-note">
                    <i class="fas fa-info-circle"></i>
                    Os ficheiros enviados são guardados neste navegador.
                    Para os disponibilizar em todos os dispositivos,
                    será necessário armazenamento online.
                </p>
            </div>
        `;

        const descriptionGroup = descriptionInput.closest('.input-group');

        if (descriptionGroup) {
            descriptionGroup.insertAdjacentElement('afterend', mediaFields);
        } else {
            form.appendChild(mediaFields);
        }
    }

    const typeInput = $('portfolio-media-type');
    const mediaInput = $('portfolio-media-file');
    const mediaURLInput = $('portfolio-media-url');
    const mediaCurrent = $('portfolio-media-current');
    const mediaHelp = $('portfolio-media-help');

    if (!typeInput || !mediaInput || !mediaURLInput || !mediaCurrent) {
        console.error('NG Studio: os campos multimédia não foram criados.');
        return;
    }

    /* =====================================================
       ATUALIZAR FORMATO DE UPLOAD
    ===================================================== */

    function updateAccept() {
        const type = typeInput.value;
        const config = TYPES[type];

        if (!config) return;

        mediaInput.accept = config.accept;

        const helpMessages = {
            image: 'Carrega uma fotografia ou imagem.',
            video: 'Carrega um vídeo em MP4, WebM ou formato compatível.',
            audio: 'Carrega um ficheiro MP3, WAV, M4A ou formato compatível.',
            pdf: 'Carrega um documento PDF.',
            document: 'Carrega um ficheiro Word, DOCX, ODT, RTF ou TXT.',
            spreadsheet: 'Carrega uma folha Excel, XLSX, XLS, CSV ou ODS.'
        };

        if (mediaHelp) {
            mediaHelp.textContent = helpMessages[type];
        }

        mediaInput.value = '';
    }

    typeInput.addEventListener('change', updateAccept);

    /* =====================================================
       BASE INDEXEDDB
    ===================================================== */

    function openDatabase() {
        if (databasePromise) {
            return databasePromise;
        }

        databasePromise = new Promise((resolve, reject) => {
            if (!window.indexedDB) {
                reject(new Error('O navegador não suporta IndexedDB.'));
                return;
            }

            const request = indexedDB.open(DB_NAME, DB_VERSION);

            request.onupgradeneeded = () => {
                const db = request.result;

                if (!db.objectStoreNames.contains(STORE_NAME)) {
                    db.createObjectStore(STORE_NAME, { keyPath: 'id' });
                }
            };

            request.onsuccess = () => {
                resolve(request.result);
            };

            request.onerror = () => {
                databasePromise = null;
                reject(
                    request.error ||
                    new Error('Não foi possível abrir a base de dados.')
                );
            };
        });

        return databasePromise;
    }

    /* =====================================================
       GUARDAR FICHEIROS
    ===================================================== */

    async function saveMediaFile(id, file) {
        const db = await openDatabase();

        return new Promise((resolve, reject) => {
            const transaction = db.transaction(STORE_NAME, 'readwrite');

            const record = {
                id,
                blob: file,
                name: file.name,
                type: file.type,
                size: file.size,
                savedAt: new Date().toISOString()
            };

            transaction.objectStore(STORE_NAME).put(record);

            transaction.oncomplete = () => {
                resolve('idb:' + id);
            };

            transaction.onerror = () => {
                reject(
                    transaction.error ||
                    new Error('Não foi possível guardar o ficheiro.')
                );
            };

            transaction.onabort = () => {
                reject(
                    transaction.error ||
                    new Error('O armazenamento foi interrompido.')
                );
            };
        });
    }

    async function readMediaBlob(id) {
        const db = await openDatabase();

        return new Promise((resolve, reject) => {
            const transaction = db.transaction(STORE_NAME, 'readonly');
            const request = transaction.objectStore(STORE_NAME).get(id);

            request.onsuccess = () => {
                resolve(
                    request.result?.blob instanceof Blob
                        ? request.result.blob
                        : null
                );
            };

            request.onerror = () => reject(request.error);
        });
    }

    async function resolvePreviewSource(source) {
        if (!source || typeof source !== 'string') return '';

        if (!source.startsWith('idb:')) return source;

        if (objectURLCache.has(source)) {
            return objectURLCache.get(source);
        }

        const id = source.slice(4);
        if (!id) return '';

        const blob = await readMediaBlob(id);
        if (!blob) return '';

        const objectURL = URL.createObjectURL(blob);
        objectURLCache.set(source, objectURL);

        return objectURL;
    }

    function releasePreviewSource(source) {
        const objectURL = objectURLCache.get(source);
        if (!objectURL) return;

        URL.revokeObjectURL(objectURL);
        objectURLCache.delete(source);
    }

    function getProjectPreviewSource(project) {
        if (project?.imagem) return project.imagem;

        if ((project?.tipo || project?.type) === 'image') {
            return getProjectSource(project);
        }

        return '';
    }

    /* =====================================================
       ELIMINAR FICHEIROS
    ===================================================== */

    async function deleteMediaFile(source) {
        if (!source || !source.startsWith('idb:')) {
            return;
        }

        const id = source.slice(4);
        releasePreviewSource(source);

        try {
            const db = await openDatabase();

            await new Promise((resolve, reject) => {
                const transaction = db.transaction(STORE_NAME, 'readwrite');

                transaction.objectStore(STORE_NAME).delete(id);

                transaction.oncomplete = () => resolve(true);
                transaction.onerror = () => reject(transaction.error);
            });
        } catch (error) {
            console.warn(
                'NG Studio: não foi possível eliminar ficheiro antigo:',
                error
            );
        }
    }

    /* =====================================================
       GUARDAR IMAGEM DE CAPA NA INDEXEDDB
    ===================================================== */

    async function saveCoverFile(file) {
        if (!file || !file.type.startsWith('image/')) {
            throw new Error(
                'A imagem de capa precisa de ser uma imagem válida.'
            );
        }

        if (file.size === 0) {
            throw new Error('A imagem de capa está vazia.');
        }

        if (file.size > MAX_COVER_SIZE) {
            throw new Error('A imagem de capa ultrapassa 20 MB.');
        }

        const extension = fileExtension(file.name);
        const allowedExtensions = ['jpg', 'jpeg', 'png', 'webp', 'gif'];

        if (!allowedExtensions.includes(extension)) {
            throw new Error(
                'Formato de capa não permitido. Utiliza JPG, PNG, WEBP ou GIF.'
            );
        }

        const id = uniqueId('cover');
        return saveMediaFile(id, file);
    }

    /* =====================================================
       ESTADO DE EDIÇÃO
    ===================================================== */

    function resetMediaFields() {
        editingId = null;
        typeInput.value = 'image';
        mediaInput.value = '';
        mediaURLInput.value = '';
        mediaCurrent.textContent = '';
        updateAccept();
    }

    function loadMediaFields(project) {
        editingId = String(project.id);

        const permittedType = TYPES[project.tipo]
            ? project.tipo
            : 'image';

        typeInput.value = permittedType;
        updateAccept();

        mediaInput.value = '';
        mediaURLInput.value = '';

        const source = getProjectSource(project);

        if (
            source &&
            !source.startsWith('idb:') &&
            !source.startsWith('data:')
        ) {
            mediaURLInput.value = source;
        }

        const coverSource = project.imagem || '';
        const details = [];

        if (source) {
            details.push(
                'Ficheiro principal: ' +
                (source.startsWith('idb:')
                    ? 'guardado neste navegador'
                    : source.startsWith('data:')
                        ? 'guardado no registo'
                        : source)
            );
        }

        if (coverSource) {
            details.push(
                'Imagem de capa: ' +
                (coverSource.startsWith('idb:')
                    ? 'guardada neste navegador'
                    : coverSource.startsWith('data:')
                        ? 'guardada no registo'
                        : coverSource)
            );
        }

        mediaCurrent.textContent = details.length
            ? details.join(' | ')
            : 'Este projeto ainda não tem ficheiros associados.';
    }

    /* =====================================================
       DETETAR AÇÕES NO PAINEL
    ===================================================== */

    document.addEventListener('click', event => {
        const target = event.target;

        if (!(target instanceof Element)) return;

        if (target.closest('#btn-abrir-form')) {
            resetMediaFields();
            return;
        }

        if (target.closest('#btn-cancelar')) {
            resetMediaFields();
            return;
        }

        const editButton = target.closest('[data-project-edit]');

        if (editButton && projectList.contains(editButton)) {
            const id = editButton.dataset.projectEdit;

            const project = readProjects().find(
                item => String(item.id) === String(id)
            );

            if (project) {
                loadMediaFields(project);
            }

            return;
        }
    }, true);

    /* =====================================================
       LISTAGEM E AÇÕES DO PORTFÓLIO
    ===================================================== */

    async function renderProjectList() {
        const version = ++renderVersion;
        const projects = readProjects();

        projectList.replaceChildren();

        if (!projects.length) {
            const row = document.createElement('tr');
            const cell = document.createElement('td');

            cell.colSpan = 4;
            cell.className = 'ng-empty';
            cell.textContent = 'Nenhum trabalho adicionado ainda.';
            cell.style.textAlign = 'center';

            row.appendChild(cell);
            projectList.appendChild(row);

            return;
        }

        for (const project of projects) {
            if (version !== renderVersion) return;

            const row = document.createElement('tr');
            const imageCell = document.createElement('td');
            const titleCell = document.createElement('td');
            const categoryCell = document.createElement('td');
            const actionsCell = document.createElement('td');

            const previewSource = getProjectPreviewSource(project);
            const previewURL = await resolvePreviewSource(previewSource);

            if (version !== renderVersion) return;

            if (previewURL) {
                const image = document.createElement('img');

                image.className = 'ng-table-thumb';
                image.src = previewURL;
                image.alt = 'Capa de ' + String(project.titulo || 'projeto');
                image.loading = 'lazy';
                image.width = 64;
                image.height = 48;

                imageCell.appendChild(image);
            } else {
                const icon = document.createElement('i');

                const icons = {
                    video: 'fa-video',
                    audio: 'fa-headphones',
                    pdf: 'fa-file-pdf',
                    document: 'fa-file-word',
                    spreadsheet: 'fa-file-excel',
                    image: 'fa-image'
                };

                icon.className = 'fas ' +
                    (icons[project.tipo] || 'fa-briefcase');

                icon.setAttribute('aria-hidden', 'true');
                imageCell.appendChild(icon);
            }

            const title = document.createElement('strong');
            title.textContent = project.titulo || 'Projeto sem título';
            titleCell.appendChild(title);

            categoryCell.textContent = project.categoria || 'Sem categoria';
            actionsCell.className = 'ng-actions';

            const editButton = document.createElement('button');

            editButton.type = 'button';
            editButton.className = 'btn-secondary';
            editButton.dataset.projectEdit = String(project.id);
            editButton.setAttribute(
                'aria-label',
                'Editar ' + (project.titulo || 'projeto')
            );
            editButton.innerHTML =
                '<i class="fas fa-pen" aria-hidden="true"></i>';

            const deleteButton = document.createElement('button');

            deleteButton.type = 'button';
            deleteButton.className = 'btn-danger';
            deleteButton.dataset.projectDelete = String(project.id);
            deleteButton.setAttribute(
                'aria-label',
                'Eliminar ' + (project.titulo || 'projeto')
            );
            deleteButton.innerHTML =
                '<i class="fas fa-trash" aria-hidden="true"></i>';

            actionsCell.append(editButton, deleteButton);
            row.append(imageCell, titleCell, categoryCell, actionsCell);

            projectList.appendChild(row);
        }
    }

    projectList.addEventListener('click', async event => {
        const target = event.target instanceof Element
            ? event.target
            : null;

        if (!target) return;

        const editButton = target.closest('[data-project-edit]');

        if (editButton && projectList.contains(editButton)) {
            const id = editButton.dataset.projectEdit;

            const project = readProjects().find(
                item => String(item.id) === String(id)
            );

            if (!project) return;

            editingId = String(project.id);
            titleInput.value = project.titulo || '';
            categoryInput.value = project.categoria || 'Design Gráfico';
            descriptionInput.value = project.descricao || '';
            coverInput.value = '';

            loadMediaFields(project);

            if (formContainer) {
                formContainer.style.display = 'block';
            }

            form.scrollIntoView({
                behavior: 'smooth',
                block: 'start'
            });

            return;
        }

        const deleteButton = target.closest('[data-project-delete]');

        if (deleteButton && projectList.contains(deleteButton)) {
            const id = deleteButton.dataset.projectDelete;
            const projects = readProjects();

            const project = projects.find(
                item => String(item.id) === String(id)
            );

            if (!project) return;

            if (!window.confirm(
                'Tens a certeza de que pretendes eliminar este trabalho?'
            )) {
                return;
            }

            const updated = projects.filter(
                item => String(item.id) !== String(id)
            );

            try {
                localStorage.setItem(
                    STORAGE_KEY,
                    JSON.stringify(updated)
                );
            } catch (error) {
                console.error('Erro ao eliminar projeto:', error);
                alert(
                    'Não foi possível atualizar a lista de projetos neste dispositivo.'
                );
                return;
            }

            await deleteMediaFile(getProjectSource(project));

            if (project.imagem !== getProjectSource(project)) {
                await deleteMediaFile(project.imagem || '');
            }

            if (editingId === String(id)) {
                resetProjectForm();

                if (formContainer) {
                    formContainer.style.display = 'none';
                }
            }

            await renderProjectList();
            notify('Trabalho eliminado.');
        }
    });

    /* =====================================================
       ABRIR E CANCELAR FORMULÁRIO
    ===================================================== */

    $('btn-abrir-form')?.addEventListener('click', () => {
        resetProjectForm();

        if (formContainer) {
            formContainer.style.display = 'block';
        }

        form.scrollIntoView({
            behavior: 'smooth',
            block: 'start'
        });
    });

    $('btn-cancelar')?.addEventListener('click', () => {
        resetProjectForm();

        if (formContainer) {
            formContainer.style.display = 'none';
        }
    });

    /* =====================================================
       REINICIAR O FORMULÁRIO
    ===================================================== */

    function resetProjectForm() {
        form.reset();
        coverInput.value = '';
        resetMediaFields();
    }

    /* =====================================================
       GUARDAR PROJETO
    ===================================================== */

    form.addEventListener('submit', async event => {
        event.preventDefault();
        event.stopImmediatePropagation();

        if (isSaving) return;
        isSaving = true;

        const submitButton = form.querySelector('[type="submit"]');

        const originalButtonText =
            submitButton?.innerHTML || 'Guardar Trabalho';

        if (submitButton) {
            submitButton.disabled = true;
            submitButton.innerHTML =
                '<i class="fas fa-spinner fa-spin"></i> A guardar...';
        }

        const newMediaReferences = [];

        try {
            const projects = readProjects();

            const old = editingId
                ? projects.find(
                    item => String(item.id) === String(editingId)
                )
                : null;

            const title = titleInput.value.trim();
            const category = categoryInput.value.trim();
            const description = descriptionInput.value.trim();
            const selectedType = typeInput.value;
            const mediaFile = mediaInput.files[0];
            const coverFile = coverInput.files[0];
            const externalURL = mediaURLInput.value.trim();

            if (!title) {
                throw new Error('Indica o título do projeto.');
            }

            if (!category) {
                throw new Error('Seleciona a categoria do projeto.');
            }

            if (!TYPES[selectedType]) {
                throw new Error('Seleciona um tipo de ficheiro válido.');
            }

            if (mediaFile) {
                validateFile(mediaFile, selectedType);
            }

            if (
                old &&
                old.tipo &&
                old.tipo !== selectedType &&
                !mediaFile &&
                !externalURL
            ) {
                throw new Error(
                    'Escolheste outro tipo de conteúdo. ' +
                    'Carrega o novo ficheiro correspondente.'
                );
            }

            let media = getProjectSource(old);

            let mediaName =
                old?.mediaNome ||
                old?.fileName ||
                '';

            if (
                old &&
                old.tipo === 'image' &&
                !old.media &&
                !old.url
            ) {
                media = '';
            }

            if (
                old &&
                !old.tipo &&
                old.imagem &&
                old.media === undefined &&
                old.url === undefined
            ) {
                media = '';
            }

            if (mediaFile) {
                const mediaId = uniqueId('media');

                const savedMediaReference = await saveMediaFile(
                    mediaId,
                    mediaFile
                );

                newMediaReferences.push(savedMediaReference);
                media = savedMediaReference;
                mediaName = mediaFile.name;

            } else if (externalURL) {
                const valid = validURL(externalURL);

                if (!valid) {
                    throw new Error(
                        'Insere um endereço válido começado por http:// ou https://.'
                    );
                }

                media = valid;
                mediaName = valid.split('/').pop() || 'Ficheiro online';
            }

            let cover = old?.imagem || '';

            if (coverFile) {
                cover = await saveCoverFile(coverFile);
                newMediaReferences.push(cover);
            }

            if (
                !media &&
                !(selectedType === 'image' && cover)
            ) {
                throw new Error(
                    'Carrega o ficheiro principal ou indica ' +
                    'um endereço online para o projeto.'
                );
            }

            const project = {
                id: old?.id || uniqueId('project'),
                titulo: title,
                categoria: category,
                descricao: description,
                imagem: cover,
                tipo: selectedType,
                media,
                mediaNome: mediaName,
                atualizadoEm: new Date().toISOString(),
                syncStatus: 'pending'
            };

            const updatedProjects = [...projects];

            const existingIndex = updatedProjects.findIndex(
                item => String(item.id) === String(project.id)
            );

            if (existingIndex >= 0) {
                updatedProjects[existingIndex] = project;
            } else {
                updatedProjects.unshift(project);
            }

            try {
                localStorage.setItem(
                    STORAGE_KEY,
                    JSON.stringify(updatedProjects)
                );
            } catch (storageError) {
                throw new Error(
                    'Não foi possível guardar os dados do projeto. ' +
                    'O armazenamento do navegador pode estar cheio.'
                );
            }

            const oldSource = getProjectSource(old);
            const oldCover = old?.imagem || '';

            if (
                oldSource &&
                oldSource !== media &&
                oldSource.startsWith('idb:')
            ) {
                await deleteMediaFile(oldSource);
            }

            if (
                oldCover &&
                oldCover !== cover &&
                oldCover !== oldSource &&
                oldCover.startsWith('idb:')
            ) {
                await deleteMediaFile(oldCover);
            }

            resetProjectForm();

            if (formContainer) {
                formContainer.style.display = 'none';
            }

            await renderProjectList();

            notify(
                old
                    ? 'Projeto atualizado com sucesso.'
                    : 'Projeto adicionado com sucesso.'
            );

            newMediaReferences.length = 0;

        } catch (error) {
            console.error('NG Studio: erro ao guardar projeto:', error);

            for (const reference of newMediaReferences) {
                await deleteMediaFile(reference);
            }

            alert(
                error.message ||
                'Ocorreu um erro ao guardar o projeto.'
            );

        } finally {
            isSaving = false;

            if (submitButton) {
                submitButton.disabled = false;
                submitButton.innerHTML = originalButtonText;
            }
        }

    }, true);

    /* =====================================================
       LIMPEZA INICIAL
    ===================================================== */

    window.addEventListener('beforeunload', () => {
        objectURLCache.forEach(url => URL.revokeObjectURL(url));
        objectURLCache.clear();
    });

    updateAccept();

    renderProjectList().catch(error => {
        console.error('NG Studio: erro ao carregar projetos:', error);
        notify('Não foi possível carregar a lista de projetos.');
    });

    console.log(
        'NG Studio: gestão administrativa de projetos carregada.'
    );

});
