# Bag3r

App de mensagens privado, só por convite, com criptografia de ponta a ponta.

- Versão para celular e navegador: https://elpeposo1983.github.io/BAG3R/
- O servidor (Supabase) apenas repassa mensagens cifradas; o histórico fica em cada aparelho.

## Controle parental (versão 7.0.0)

- Toda conta é de **criança** ou de **responsável**. Uma criança só começa a usar o app depois que um responsável aprova ou vincula a conta.
- Para duas crianças conversarem, um responsável de cada lado aprova a amizade. O servidor recusa qualquer mensagem fora dessas regras.
- O painel **Ajustes → Família** mostra aos responsáveis: amigos aprovados, pedidos de amizade, contatos e grupos do aparelho, quando a criança esteve online, os aparelhos e quantas mensagens ela mandou por dia. O conteúdo das mensagens continua cifrado: ninguém além de quem conversa consegue ler.
- O responsável define horários sem Bag3r. Nesses horários a criança só fala com os próprios responsáveis e não recebe avisos de mensagem.
- A criança pode escolher mostrar uma mensagem ou conversa para o responsável.
- O código do servidor fica em `supabase/` (migração, edge functions e testes: `supabase/testes/rodar.sh`).
