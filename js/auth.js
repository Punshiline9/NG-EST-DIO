
(() => {
    'use strict';

    const isAdminPage = /\/admin\.html$/i.test(window.location.pathname);

    if (isAdminPage && document.body) {
        document.body.style.visibility = 'hidden';
    }

    function getSupabaseClient() {
        try {
            if (typeof supabaseClient !== 'undefined' && supabaseClient) {
                return supabaseClient;
            }
        } catch (error) {
            console.error('NG Studio: erro ao obter Supabase.', error);
        }
        return null;
    }

    function showModal(title, message, isError = true) {
        const modal = document.getElementById('custom-modal');
        const modalTitle = document.getElementById('modal-title');
        const modalMessage = document.getElementById('modal-message');
        const modalCard = document.querySelector('.modal-card');
        const modalIcon = document.getElementById('modal-icon');

        if (!modal || !modalTitle || !modalMessage) {
            alert(message);
            return;
        }

        modalTitle.textContent = title;
        modalMessage.textContent = message;

        if (modalCard) {
            modalCard.classList.toggle('success', !isError);
        }

        if (modalIcon) {
            modalIcon.innerHTML = isError
                ? '<i class="fas fa-times" aria-hidden="true"></i>'
                : '<i class="fas fa-check" aria-hidden="true"></i>';
        }

        modal.classList.add('active');
    }

    function showAdminBlocked(message) {
        document.body.style.visibility = 'visible';
        document.body.replaceChildren();

        const main = document.createElement('main');
        main.style.cssText = [
            'min-height:100vh',
            'display:flex',
            'flex-direction:column',
            'justify-content:center',
            'align-items:center',
            'gap:16px',
            'padding:32px',
            'text-align:center',
            'font-family:Arial,sans-serif',
            'background:#fdf8f2',
            'color:#2b1006'
        ].join(';');

        const title = document.createElement('h1');
        title.textContent = 'Acesso ao painel indisponível';

        const description = document.createElement('p');
        description.textContent = message;
        description.style.maxWidth = '560px';

        const link = document.createElement('a');
        link.href = 'login.html';
        link.textContent = 'Voltar ao login';
        link.style.cssText = 'color:#8a5b24;font-weight:600';

        main.append(title, description, link);
        document.body.appendChild(main);
    }

    function redirectToLogin(reason) {
        const url = new URL('login.html', window.location.href);
        if (reason) url.searchParams.set('motivo', reason);
        window.location.replace(url.href);
    }

    async function hasAdminPermission(client, userId) {
        const { data, error } = await client
            .from('ng_admins')
            .select('user_id')
            .eq('user_id', userId)
            .maybeSingle();

        if (error) {
            console.error('Erro ao verificar permissões:', error);
            throw new Error('Não foi possível confirmar as permissões administrativas.');
        }

        return Boolean(data && data.user_id === userId);
    }

    function setupPasswordVisibility() {
        const toggle = document.getElementById('toggle-password');
        const input = document.getElementById('password');

        if (!toggle || !input) return;

        const changeVisibility = () => {
            const show = input.type === 'password';
            input.type = show ? 'text' : 'password';

            toggle.classList.toggle('fa-eye', show);
            toggle.classList.toggle('fa-eye-slash', !show);

            toggle.setAttribute(
                'aria-label',
                show ? 'Ocultar palavra-passe' : 'Mostrar palavra-passe'
            );

            toggle.setAttribute('aria-pressed', String(show));
        };

        toggle.setAttribute('role', 'button');
        toggle.setAttribute('tabindex', '0');
        toggle.setAttribute('aria-label', 'Mostrar palavra-passe');

        toggle.addEventListener('click', changeVisibility);

        toggle.addEventListener('keydown', event => {
            if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                changeVisibility();
            }
        });
    }

    function setupModal() {
        const modal = document.getElementById('custom-modal');
        const close = document.getElementById('modal-close');

        if (close && modal) {
            close.addEventListener('click', () => {
                modal.classList.remove('active');
            });
        }

        if (modal) {
            modal.addEventListener('click', event => {
                if (event.target === modal) {
                    modal.classList.remove('active');
                }
            });
        }
    }

    function showLoginReason() {
        const reason = new URLSearchParams(window.location.search).get('motivo');

        if (reason === 'sessao') {
            showModal(
                'Sessão necessária',
                'Inicia sessão para aceder ao painel administrativo.'
            );
        } else if (reason === 'permissao') {
            showModal(
                'Acesso não autorizado',
                'Esta conta não tem permissões de administrador.'
            );
        }
    }

    async function setupLogin(client) {
        const form = document.getElementById('login-form');
        if (!form) return;

        showLoginReason();

        const emailInput = document.getElementById('email');
        const passwordInput = document.getElementById('password');
        const submitButton = form.querySelector('button[type="submit"]');

        try {
            const { data, error } = await client.auth.getUser();

            if (!error && data.user) {
                if (await hasAdminPermission(client, data.user.id)) {
                    window.location.replace('admin.html');
                    return;
                }

                await client.auth.signOut({ scope: 'local' });
            }
        } catch (error) {
            console.warn('Erro ao validar sessão anterior:', error);
            await client.auth.signOut({ scope: 'local' });
        }

        form.addEventListener('submit', async event => {
            event.preventDefault();

            const email = emailInput
                ? emailInput.value.trim().toLowerCase()
                : '';

            const password = passwordInput
                ? passwordInput.value
                : '';

            if (!email || !password) {
                showModal(
                    'Dados em falta',
                    'Preenche o e-mail e a palavra-passe.'
                );
                return;
            }

            const originalText = submitButton
                ? submitButton.textContent
                : '';

            if (submitButton) {
                submitButton.disabled = true;
                submitButton.textContent = 'A verificar...';
            }

            try {
                const { error: signInError } =
                    await client.auth.signInWithPassword({
                        email,
                        password
                    });

                if (signInError) {
                    throw new Error('E-mail ou palavra-passe incorretos.');
                }

                const { data: userData, error: userError } =
                    await client.auth.getUser();

                if (userError || !userData.user) {
                    throw new Error(
                        'Não foi possível validar a sessão. Tenta novamente.'
                    );
                }

                const isAdmin = await hasAdminPermission(
                    client,
                    userData.user.id
                );

                if (!isAdmin) {
                    await client.auth.signOut({ scope: 'local' });

                    showModal(
                        'Acesso não autorizado',
                        'A conta foi autenticada, mas não tem permissões de administrador.'
                    );
                    return;
                }

                showModal(
                    'Autenticação concluída',
                    'Acesso autorizado. A abrir o painel...',
                    false
                );

                window.setTimeout(() => {
                    window.location.replace('admin.html');
                }, 700);

            } catch (error) {
                await client.auth.signOut({ scope: 'local' });

                console.error('Falha no login:', error);

                showModal(
                    'Não foi possível entrar',
                    error.message ||
                    'Ocorreu um erro. Verifica a ligação e tenta novamente.'
                );

            } finally {
                if (submitButton) {
                    submitButton.disabled = false;
                    submitButton.textContent =
                        originalText || 'Entrar no Painel';
                }
            }
        });
    }

    async function protectAdminPage(client) {
        try {
            const { data, error } = await client.auth.getUser();

            if (error || !data.user) {
                redirectToLogin('sessao');
                return;
            }

            const isAdmin = await hasAdminPermission(
                client,
                data.user.id
            );

            if (!isAdmin) {
                await client.auth.signOut({ scope: 'local' });
                redirectToLogin('permissao');
                return;
            }

            const logoutButton =
                document.getElementById('btn-logout');

            if (logoutButton) {
                logoutButton.addEventListener('click', async () => {
                    logoutButton.disabled = true;
                    logoutButton.textContent = 'A terminar sessão...';

                    const { error: signOutError } =
                        await client.auth.signOut({ scope: 'local' });

                    if (signOutError) {
                        console.error('Erro ao terminar sessão:', signOutError);
                    }

                    window.location.replace('login.html');
                });
            }

            document.body.style.visibility = 'visible';

        } catch (error) {
            console.error('Erro ao validar acesso:', error);

            showAdminBlocked(
                'Não foi possível validar a sessão e as permissões. Confirma a ligação ao Supabase, a tabela public.ng_admins e as respetivas políticas RLS.'
            );
        }
    }

    async function init() {
        setupPasswordVisibility();
        setupModal();

        const client = getSupabaseClient();

        if (!client || !client.auth) {
            const message =
                'O Supabase ainda não está carregado. É necessário carregar a biblioteca Supabase e js/supabase.js antes de js/auth.js.';

            if (isAdminPage) {
                showAdminBlocked(message);
            } else {
                showModal(
                    'Serviço de autenticação indisponível',
                    message
                );
            }

            return;
        }

        if (isAdminPage) {
            await protectAdminPage(client);
        } else {
            await setupLogin(client);
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init, { once: true });
    } else {
        init();
    }
})();
