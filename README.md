# Bag3r

App de mensagens privado, só por convite, com criptografia de ponta a ponta.

- Versão para celular e navegador: https://elpeposo1983.github.io/BAG3R/
- O servidor (Supabase) apenas repassa mensagens cifradas; o histórico fica em cada aparelho.

## Controle parental (versão 7.6)

- Toda conta é de **criança** ou de **responsável**. Uma criança só começa a usar o app depois que um responsável aprova ou vincula a conta.
- Para duas crianças conversarem, um responsável de cada lado aprova a amizade. O servidor recusa qualquer mensagem fora dessas regras.
- O painel **Ajustes → Família** mostra aos responsáveis: amigos aprovados, pedidos de amizade, contatos e grupos do aparelho, quando a criança esteve online, os aparelhos e quantas mensagens ela mandou por dia. O conteúdo das mensagens continua cifrado: ninguém além de quem conversa consegue ler.
- O responsável define horários sem Bag3r. Nesses horários a criança só fala com os próprios responsáveis e não recebe avisos de mensagem.
- A criança pode escolher mostrar uma mensagem ou conversa para o responsável. Quando ela faz isso, os responsáveis de **todas** as crianças daquela conversa recebem o aviso "O botão “Mostrar pro responsável” foi acionado em uma conversa de que seu filho faz parte." (sem conteúdo e sem dizer quem apertou).
- **Relatório do dia** (7.1): no painel Família, para cada filho, com quem conversou em cada um dos últimos 7 dias, quantas mensagens enviou e recebeu e o tempo aproximado (faixas de 5 minutos com mensagens). Às 20h30 os responsáveis recebem um aviso para ver o relatório. O servidor guarda esse resumo só para contas de criança e apaga depois de 31 dias.
- No Bag3r ninguém apaga nem muda mensagens: nem as crianças, nem os responsáveis.
- **Permissões** (7.3): no painel Família o responsável liga ou desliga, para cada filho, a câmera nas videochamadas (desligada: só ligação de voz; o servidor também recusa) e criar figurinhas com foto e enviar GIFs (desligado: só as figurinhas prontas). Sem escolha, fica liberado.
- **Salvar como**: apelido que só você vê para um amigo; o amigo não vê a mudança.
- **Videochamada** (7.2): quando uma criança começa uma videochamada com outra criança, os responsáveis das duas recebem "<criança> iniciou uma chamada de vídeo com <outra criança>.". Durante a videochamada, o nome de quem está vendo e a hora aparecem como marca d'água na tela. O navegador não permite bloquear print de tela; a marca d'água identifica quem tirou um print.
- **Segurança e privacidade** (7.4):
  - **Denunciar e esconder**: segurando o dedo numa mensagem recebida. Ela some da tela; os responsáveis de quem denunciou, os de quem mandou (sem saber quem denunciou) e o administrador recebem um aviso. O conteúdo não sai do aparelho.
  - **Aparelho novo**: quando a conta é aberta num aparelho novo, a própria pessoa é avisada e, se for criança, os responsáveis também. Em **Ajustes → Aparelhos conectados** dá para ver e remover aparelhos.
  - Senha trocada por outra pessoa (responsável ou recuperação) gera aviso para o dono da conta.
  - O administrador só redefine senha/nome de **responsáveis**; a senha de uma criança, só os responsáveis dela.
  - **Excluir conta** (LGPD, art. 18): adultos em Ajustes; crianças pelo responsável, no painel Família. Apaga tudo no servidor.
  - Limite de 20 pedidos de amizade por dia; permissão de **enviar localização** no painel.
  - A biblioteca do Supabase agora vem junto com o app (`vendor-supabase.js`, supabase-js 2.120.0), sem depender de CDN.
  - **Esqueci a senha de administrador** (tela de entrada): manda um link para o e-mail de recuperação guardado no cofre do servidor (não está no código).
- **Filtro de conteúdo** (7.5): roda só no aparelho da criança, antes de cifrar. Mensagens com ofensas, ameaças ou conteúdo sexual não são enviadas; as que chegam assim ficam escondidas (ofensa: "ver mesmo assim"; sexual/aliciamento: escondida e os responsáveis avisados). Frases de tristeza/risco são enviadas, a criança vê o CVV (188) e os responsáveis são avisados. O servidor recebe só a categoria, nunca o texto. É uma lista de palavras: não analisa fotos e pode ser contornado. Na conversa direta da criança com um responsável dela o filtro fica desligado (7.6.3), para ela poder contar o que aconteceu.
- **Permissões novas** (7.5): enviar anexos (fotos, vídeos, arquivos, câmera), salvar fotos/vídeos no aparelho e gravar áudios.
- A criança não consegue bloquear os próprios responsáveis.
- Vincular filho por código só funciona para criança sem responsável; para entrar como outro responsável é preciso o convite de um responsável atual. O aviso de denúncia para o administrador não traz nomes de crianças de outras famílias.
- **Privacidade e consentimento** (7.6): Aviso de Privacidade, versão para crianças e Termo de Consentimento do responsável (LGPD art. 14) em `termos.js`, também publicados em `privacidade.html`. A criança só conversa com amigos depois que um responsável aceita o termo na versão atual (com os responsáveis ela sempre fala). O responsável pode revogar no painel. Ajustes → **Baixar meus dados** gera um arquivo com tudo o que o servidor guarda (e os dados dos filhos, para responsáveis). Prazos de guarda aplicados todo dia. Ao mudar os textos de forma que altere o tratamento, troque a versão em `termos.js` e em `private.versao_termos()`.
- O código do servidor fica em `supabase/` (migração, edge functions e testes: `supabase/testes/rodar.sh`).
- **Aviso de ligação** (7.6.8, corrigido na 7.6.9: o aviso de ligação não espera os 15 s nem os 45 s de "online" dos avisos de mensagem): quando alguém liga (voz ou vídeo), quem recebe vê a tela de ligação e o celular vibra sem parar até atender ou recusar. Com o app fechado ou em segundo plano, chega um aviso na tela ("Alguém está te ligando no Bag3r") que fica até a pessoa tocar e vibra forte. O aviso não diz quem liga: o servidor continua sem saber o conteúdo.
- **Atender ou recusar pelo aviso** (7.7.0): no Android o aviso de ligação traz os botões **Atender** (abre o app e já atende) e **Recusar** (quem ligou vê "Chamada recusada"). No iPhone a Apple não permite botões em avisos de app web: tocar no aviso abre o app na tela de atender.
