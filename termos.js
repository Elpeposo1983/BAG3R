// Bag3r: Aviso de Privacidade, Termo de Consentimento dos responsáveis e aviso para crianças.
// Usado pelo app (telas de aceite) e pela página pública privacidade.html.
// Ao mudar qualquer texto que altere o que é feito com os dados, troque a VERSAO aqui e em
// private.versao_termos() no servidor: todos os responsáveis terão de aceitar de novo.
window.BAG3R_TERMOS = (() => {
  const VERSAO = '2026-12-10';
  const DATA = '10 de dezembro de 2026';

  const privacidade = `
<h2>Aviso de Privacidade do Bag3r</h2>
<p class="small">Versão ${VERSAO} · vale a partir de ${DATA}</p>

<h3>1. Quem cuida dos seus dados</h3>
<p>O Bag3r é um aplicativo de conversa criado pelo Lucas Kahn, de 10 anos, para falar com amigos em segurança. Quem responde pelo tratamento dos dados (o <b>controlador</b>, na Lei Geral de Proteção de Dados, LGPD, Lei 13.709/2018) é <b>Pedro Kahn</b>, pai do Lucas e administrador do Bag3r, pessoa física, sem fins lucrativos. O Bag3r não tem anúncios, não vende dados e não usa ferramentas de rastreamento ou de análise de comportamento.</p>
<p><b>Canal de contato:</b> pelo próprio Bag3r, mandando mensagem para o administrador (<b>“Pai do Lucas Kahn”</b>), ou pelo grupo de WhatsApp da turma. Como é um serviço pequeno, não há encarregado de dados formalmente indicado (Resolução CD/ANPD nº 2/2022, art. 11); esse canal faz esse papel.</p>

<h3>2. A ideia principal: o mínimo de dados</h3>
<ul>
<li><b>As mensagens são cifradas de ponta a ponta.</b> Textos, fotos, vídeos, áudios, figurinhas, localizações e enquetes são cifrados no aparelho de quem envia, com chaves que só existem nos aparelhos (ECDH P-256, HKDF e AES-GCM de 256 bits). O servidor só guarda o “envelope” fechado até ele ser entregue. <b>Nem o servidor, nem o administrador, nem os responsáveis conseguem ler as conversas.</b></li>
<li>O histórico de conversas fica <b>só nos aparelhos</b>.</li>
<li>No servidor ficam apenas os dados necessários para o app funcionar e para as ferramentas de segurança das crianças (lista abaixo).</li>
</ul>

<h3>3. O que o servidor guarda, para quê e por quanto tempo</h3>
<table>
<tr><th>Dado</th><th>Para quê</th><th>Por quanto tempo</th></tr>
<tr><td>Nome no Bag3r (de preferência só o primeiro nome) e um código derivado dele</td><td>Entrar no app e ser encontrado pelos amigos aprovados</td><td>Enquanto a conta existir</td></tr>
<tr><td>Senha</td><td>Entrar no app. Fica guardada de forma embaralhada (hash); ninguém consegue ver</td><td>Enquanto a conta existir</td></tr>
<tr><td>Tipo de conta (criança ou responsável), situação (ativa, aguardando, pausada) e quem é responsável por quem</td><td>Controle parental</td><td>Enquanto a conta existir</td></tr>
<tr><td>Aparelhos: tipo (Android, iPhone, Windows, navegador), chave pública de criptografia, data de cadastro e último acesso</td><td>Entregar as mensagens cifradas no aparelho certo; avisar de aparelho novo; mostrar “visto por último” aos responsáveis</td><td>Enquanto o aparelho estiver ligado à conta</td></tr>
<tr><td>Endereço de avisos do celular (push)</td><td>Avisar que chegou mensagem (o aviso vai vazio ou cifrado)</td><td>Enquanto os avisos estiverem ligados</td></tr>
<tr><td>Mensagens e arquivos cifrados aguardando entrega</td><td>Entregar ao destinatário</td><td>Apagados ao serem entregues; no máximo 30 dias</td></tr>
<tr><td>Amizades entre crianças (quem pediu, quem aprovou e quando)</td><td>Só amigos aprovados conversam</td><td>Enquanto a amizade existir</td></tr>
<tr><td>Horários sem Bag3r e permissões escolhidas pelos responsáveis</td><td>Controle parental</td><td>Enquanto a conta existir</td></tr>
<tr><td>Contagem de mensagens enviadas por dia (criança)</td><td>Gráfico de uso no painel dos responsáveis</td><td>31 dias</td></tr>
<tr><td>Relatório do dia (criança): com quem conversou, quantas mensagens enviou e recebeu e faixas de 5 minutos com conversa</td><td>Relatório diário para os responsáveis</td><td>31 dias</td></tr>
<tr><td>Avisos para responsáveis e usuários (ex.: “Mostrar pro responsável”, videochamada iniciada, denúncia, aparelho novo, senha trocada, filtro de conteúdo)</td><td>Segurança das crianças e da conta</td><td>90 dias</td></tr>
<tr><td>Registros de tentativas (pedidos de amizade, denúncias, filtro)</td><td>Limites contra abuso</td><td>7 dias</td></tr>
<tr><td>Consentimentos dos responsáveis e leitura deste aviso (versão e data)</td><td>Comprovar o consentimento exigido pela LGPD</td><td>Enquanto a conta existir</td></tr>
<tr><td>Convites gerados</td><td>Só entra quem foi convidado</td><td>Até 30 dias depois de vencerem</td></tr>
<tr><td>Endereço IP e dados técnicos de acesso</td><td>Funcionamento e segurança do servidor (registros automáticos do provedor)</td><td>Pelo prazo do provedor (em geral poucos dias)</td></tr>
<tr><td>E-mail de recuperação (só do administrador)</td><td>Recuperar o acesso de administrador</td><td>Guardado em cofre cifrado do servidor, fora do código do app</td></tr>
</table>
<p>As contas não pedem e-mail, telefone, CPF, data de nascimento, endereço nem foto. A foto de perfil, se a pessoa quiser colocar, vai cifrada só para os contatos.</p>

<h3>4. O que fica só no aparelho</h3>
<p>Conversas, fotos e arquivos recebidos, contatos e apelidos (“Salvar como”), figurinhas criadas e as chaves de criptografia. Quem tem o aparelho em mãos pode ver o que está nele; por isso use bloqueio de tela. O “backup cifrado” é um arquivo protegido por senha que fica com você.</p>

<h3>5. O que os responsáveis veem (e o que não veem)</h3>
<p><b>Veem:</b> amigos aprovados e pedidos de amizade; quando a criança esteve online e em quais aparelhos; quantas mensagens ela enviou por dia; o relatório do dia (com quem conversou e por quanto tempo, aproximadamente); a lista de contatos e grupos que o aparelho da criança envia cifrada para eles; os avisos de segurança.</p>
<p><b>Não veem:</b> o conteúdo das conversas, a não ser que a própria criança use “Mostrar pro responsável”. Um responsável só tem acesso aos próprios filhos, nunca a outras crianças.</p>

<h3>6. Filtro de conteúdo e avisos de segurança</h3>
<p>No aparelho da criança, uma lista de palavras barra ofensas, ameaças e conteúdo sexual antes do envio e esconde mensagens assim que chegam. O texto nunca sai do aparelho por causa do filtro: o servidor recebe só o tipo (ofensa, conteúdo sexual ou sinal de tristeza) para avisar os responsáveis daquela criança. O filtro não analisa fotos, vídeos nem áudios, pode errar e não substitui o acompanhamento dos adultos. Na conversa direta entre a criança e um responsável dela o filtro não é aplicado, para que ela possa contar o que aconteceu.</p>

<h3>7. Por que podemos tratar esses dados (bases legais)</h3>
<ul>
<li><b>Crianças:</b> consentimento específico e em destaque de pelo menos um dos pais ou responsável legal (LGPD, art. 14, §1º), dado no próprio app pelo Termo de Consentimento. As ferramentas de segurança existem no melhor interesse da criança (art. 14, caput). Sem o consentimento, a conta da criança só fala com os próprios responsáveis.</li>
<li><b>Adultos (responsáveis):</b> execução do serviço que a pessoa pediu ao criar a conta (art. 7º, V) e cumprimento de obrigação legal quando houver (art. 7º, II).</li>
</ul>

<h3>8. Com quem os dados são compartilhados</h3>
<p>Nunca vendemos nem cedemos dados. Para o app funcionar, usamos estes prestadores (operadores):</p>
<ul>
<li><b>Supabase</b>: servidor, banco de dados e armazenamento temporário dos arquivos cifrados. Os dados ficam em São Paulo (Brasil), na infraestrutura da Amazon Web Services.</li>
<li><b>GitHub Pages</b> (GitHub/Microsoft, EUA): hospeda os arquivos do app. Registra o endereço IP de quem abre o app.</li>
<li><b>Serviços de aviso do celular</b> (Google, Apple, Mozilla ou Microsoft, conforme o aparelho): recebem avisos vazios ou cifrados, sem conteúdo.</li>
<li><b>Apoio para chamadas</b> (Google STUN e Metered/Open Relay): ajudam a ligação a conectar e podem ver o endereço IP. As chamadas são cifradas e esses serviços não têm acesso ao áudio nem ao vídeo.</li>
<li><b>OpenStreetMap</b>: quando alguém abre uma localização recebida, o aparelho baixa o mapa daquela região. O OpenStreetMap vê o IP e a região do mapa. O botão “abrir no Google Maps” só envia a localização ao Google se for tocado.</li>
</ul>
<p>Alguns desses prestadores são estrangeiros. Essa transferência internacional segue o art. 33 da LGPD, com prestadores que adotam cláusulas contratuais e medidas de segurança próprias.</p>
<p>Podemos entregar dados a autoridades quando a lei ou uma ordem judicial exigir. Mesmo assim, o servidor não tem o conteúdo das conversas.</p>

<h3>9. Segurança</h3>
<p>Criptografia de ponta a ponta; senhas guardadas com hash; regras no banco de dados que só deixam cada pessoa ver o que é dela (e os responsáveis, os dados dos próprios filhos); limites contra abuso; aviso quando a conta abre em aparelho novo ou quando a senha é trocada por outra pessoa; o código do app é aberto e pode ser conferido. Se acontecer um incidente de segurança que possa causar risco ou dano relevante, avisaremos as pessoas afetadas e a Autoridade Nacional de Proteção de Dados (ANPD), como manda o art. 48 da LGPD.</p>

<h3>10. Seus direitos e como exercê-los (LGPD, art. 18)</h3>
<ul>
<li><b>Confirmar e acessar os dados, e levá-los com você:</b> Ajustes → <b>Baixar meus dados</b> (o responsável recebe também os dados dos filhos).</li>
<li><b>Corrigir:</b> Ajustes → Mudar meu nome (o responsável muda o nome do filho).</li>
<li><b>Excluir:</b> Ajustes → <b>Excluir minha conta</b>; a conta da criança é excluída pelo responsável, no painel Família. Tudo é apagado do servidor.</li>
<li><b>Revogar o consentimento:</b> painel Família → <b>Revogar consentimento</b>. A criança volta a falar só com os responsáveis até alguém consentir de novo ou a conta ser excluída.</li>
<li><b>Saber com quem compartilhamos</b> (item 8), <b>pedir informações</b> e <b>reclamar</b>: pelo canal do item 1. Você também pode reclamar na ANPD (gov.br/anpd).</li>
</ul>
<p>Respondemos pelo canal de contato em até 15 dias.</p>

<h3>11. Mudanças neste aviso</h3>
<p>Se mudarmos o que é feito com os dados, a versão muda e o app pede um novo aceite. Versões antigas ficam disponíveis com o administrador.</p>
`;

  const consentimento = (crianca, responsavel) => `
<h2>Termo de Consentimento do Responsável</h2>
<p class="small">Versão ${VERSAO} · LGPD (Lei 13.709/2018), art. 14, §1º, e Estatuto da Criança e do Adolescente</p>
<p>Eu, <b>${responsavel}</b>, responsável pela conta da criança <b>${crianca}</b> no Bag3r, declaro que:</p>
<ol>
<li><b>Sou pai, mãe ou responsável legal</b> por ${crianca}.</li>
<li><b>Li o Aviso de Privacidade do Bag3r</b> e entendi quais dados de ${crianca} ficam no servidor (nome no app, aparelhos, amizades, horários, permissões, contagem de mensagens por dia, relatório de com quem conversou e por quanto tempo, avisos de segurança), para quê e por quanto tempo.</li>
<li><b>Autorizo</b> o tratamento desses dados para a finalidade única de ${crianca} usar o Bag3r para conversar com amigos aprovados pelos responsáveis e para as ferramentas de segurança: aprovação de amizades, horários, permissões, relatório do dia, filtro de conteúdo, denúncias e avisos.</li>
<li>Sei que <b>as conversas são cifradas de ponta a ponta</b>. Nem eu, nem o administrador, nem o servidor lemos o conteúdo, a não ser que ${crianca} escolha “Mostrar pro responsável”.</li>
<li>Sei que o <b>filtro de conteúdo</b> funciona por lista de palavras, no aparelho. Ele pode errar e não analisa fotos, vídeos nem áudios. Ele <b>não substitui</b> o meu acompanhamento.</li>
<li>Comprometo-me a <b>aprovar amizades com cuidado</b>, só de crianças que conheço ou cuja família conheço; a orientar ${crianca} sobre as regras do Bag3r; e a <b>não usar o app para vigiar ou expor outras crianças</b>.</li>
<li>Sei que o Bag3r é um projeto familiar, sem fins lucrativos e sem garantia de funcionamento contínuo.</li>
<li>Sei que posso, a qualquer momento e sem custo: <b>revogar este consentimento</b>, <b>baixar os dados</b> e <b>excluir a conta</b> de ${crianca}, pelo painel Família; e falar com o administrador pelo canal do Aviso de Privacidade.</li>
</ol>
<p class="small">O aceite fica registrado no servidor com a data, a versão deste termo e a identificação da sua conta. O consentimento de um responsável basta para liberar a criança.</p>
`;

  const criancas = `
<h2>Seus dados no Bag3r (para crianças)</h2>
<ul>
<li>🔒 <b>Suas mensagens são secretas</b>: só você e quem recebe conseguem ler. Nem o servidor, nem os adultos.</li>
<li>👀 <b>Seus responsáveis veem</b> quem são seus amigos, com quem você conversou no dia, por quanto tempo e quantas mensagens mandou. Eles <b>não veem o que você escreveu</b>, a não ser que você mostre.</li>
<li>🛑 <b>O filtro</b> barra palavras que magoam e esconde mensagens ruins. Se acontecer várias vezes, ou se for algo sério, seus responsáveis recebem um aviso (sem ver a mensagem).</li>
<li>🚩 <b>Recebeu algo estranho, que deu medo ou que pediu segredo?</b> Segure o dedo na mensagem e toque em “Denunciar e esconder”, e fale com um adulto. Você não fez nada de errado.</li>
<li>🙈 Não passe seu endereço, telefone, escola ou fotos suas para quem você não conhece pessoalmente.</li>
<li>🗑️ Se quiser apagar sua conta, peça ao seu responsável.</li>
</ul>
`;

  return { VERSAO, DATA, privacidade, consentimento, criancas };
})();
