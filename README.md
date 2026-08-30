<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Receptor de Áudio Mobile

Receba áudios de vários celulares (em redes Wi-Fi/dados diferentes) em um único
computador "receptor". Cada gravação entra numa **fila** e é **reproduzida
automaticamente**, uma de cada vez, na ordem de chegada — então se dois
celulares enviarem ao mesmo tempo, os áudios não se sobrepõem.

## Como funciona

- **Emissor (celular)**: abre a página em modo `?mode=sender`, grava ou envia
  um arquivo de áudio, e transmite para uma "sala" (`roomId`).
- **Receptor (computador)**: fica com a página aberta, recebe cada áudio via
  SSE (Server-Sent Events) em tempo real e toca automaticamente assim que
  chega — respeitando a fila (não interrompe o áudio em reprodução).
- **Fila automática**: cada áudio recebido fica marcado como "não ouvido"
  até ser reproduzido; o receptor sempre toca o mais antigo pendente primeiro.
  É possível pausar a reprodução automática no botão "Fila Automática" no
  topo da tela do receptor.
- Por política dos navegadores, a reprodução automática com som só é
  liberada após um primeiro toque/clique na página — um aviso aparece até
  isso acontecer.

## Armazenamento, senha e limites

- **Onde os áudios ficam salvos**: em **memória (RAM)** do processo do
  servidor — não há disco nem banco de dados. Isso significa que os áudios
  **somem a cada reinício do servidor** (novo deploy, o processo dormir no
  plano free do Render após ~15 min sem uso, ou um crash). Se precisar de
  persistência real entre reinícios, é preciso evoluir para um banco de
  dados ou storage externo (S3, etc.) — não implementado aqui.
- **Limite de armazenamento**: por padrão, até **150MB por sala**
  (configurável via `STORAGE_LIMIT_MB`). Ao ultrapassar o limite, os áudios
  mais antigos **já ouvidos** são apagados automaticamente para abrir espaço.
  Cada upload individual também tem um teto de 50MB.
- **Excluir áudios**: no painel do receptor, cada item da lista tem um ícone
  de lixeira para excluir individualmente, e o ícone de lixeira no topo do
  painel "Transmissões" apaga todos os áudios da sala atual.
- **Senha de acesso**: defina a variável de ambiente `APP_PASSWORD` para
  exigir usuário/senha (HTTP Basic Auth nativo do navegador) antes de
  qualquer acesso ao app — tanto no modo receptor quanto no emissor. Sem essa
  variável definida, o app fica aberto (útil para desenvolvimento local).

## Rodar localmente

**Pré-requisitos:** Node.js 18+

1. Instale as dependências:
   ```
   npm install
   ```
2. Copie `.env.example` para `.env` e defina sua `GEMINI_API_KEY` (opcional —
   sem ela, transcrição/resumo por IA usam um modo de simulação local).
3. Rode o app:
   ```
   npm run dev
   ```
4. Abra `http://localhost:3000` no computador (modo receptor) e, no celular
   (na mesma rede, para teste local), abra o mesmo endereço com
   `?mode=sender&room=SEU_CODIGO` ou use o botão "Parear Celular" (QR Code).

## Publicar no GitHub + Render (acesso via internet, redes diferentes)

Para que celulares em redes Wi-Fi diferentes consigam enviar áudio, o
servidor precisa estar acessível pela internet — não apenas na rede local.

1. Suba este projeto para um repositório no GitHub.
2. Crie uma conta em [render.com](https://render.com) e escolha
   **New + → Blueprint**, apontando para o seu repositório. O arquivo
   [`render.yaml`](render.yaml) já configura o build/start automaticamente.
3. Nas variáveis de ambiente do serviço, preencha `GEMINI_API_KEY`, `APP_URL`
   (a própria URL pública que o Render vai gerar, ex.:
   `https://receptor-de-audio-mobile.onrender.com`) e, se quiser exigir senha
   para acessar o link, `APP_PASSWORD`.
4. Após o deploy, acesse a URL pública no computador (receptor) e compartilhe
   o link/QR Code de emissor com os celulares — eles podem estar em
   qualquer rede.

> No plano gratuito do Render, o servidor "dorme" após um período sem uso e
> demora alguns segundos para acordar na primeira requisição.
