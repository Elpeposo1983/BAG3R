# Bag3r

App de mensagens privado, só por convite, com criptografia de ponta a ponta.

- Versão para celular e navegador: https://elpeposo1983.github.io/BAG3R/
- O servidor (Supabase) apenas repassa mensagens cifradas; o histórico fica em cada aparelho.

## Controle parental (versão 7.3)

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
- O código do servidor fica em `supabase/` (migração, edge functions e testes: `supabase/testes/rodar.sh`).
