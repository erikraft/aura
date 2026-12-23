# AURA — Matemática em forma de som

Experimento sonoro de ErikrafT: composição generativa criada por seis expressões matemáticas e sintetizada diretamente no navegador.

Não há arquivo de música pré-gravado. O projeto não carrega MP3, OGG ou WAV. A Web Audio API gera o sinal em tempo real e o canvas visualiza o sinal analisado pelo navegador.

## GitHub Pages
Site estático, sem build, Node, servidor ou backend. Em Settings → Pages, publique a partir da branch main e pasta raiz (/). Configure domínio e DNS separadamente caso use domínio próprio.

## Estrutura
- index.html: player, visualização, apresentação e equações.
- assets/js/audio.js: síntese procedural e mapeamento matemático.
- assets/js/site.js: controles, canvas e consentimento local.
- assets/js/i18n.js: português e inglês.
- privacy.html e terms.html: informações legais.
- assets/css/style.css: identidade visual responsiva.

## Interpretação matemática
A imagem de referência não define os valores das tabelas K, M, L e d nem todas as escalas e variáveis temporais. Não é possível recuperar uma única música exata apenas a partir da imagem. Por isso, audio.js define tabelas determinísticas e normalizações explícitas. O resultado é uma interpretação musical reproduzível das expressões, não uma transcrição de uma partitura completamente especificada.

## Áudio
A reprodução começa após interação do usuário, conforme políticas de autoplay. O botão alterna play/pause e o volume é ajustável. O gráfico lê o AnalyserNode em tempo real. A implementação usa ScriptProcessorNode por compatibilidade; uma migração futura para AudioWorklet pode reduzir latência.

## AdSense e privacidade
O script do Google AdSense usa publisher ID ca-pub-1477028759874372, igual ao site de referência. O aviso de cookies atual grava a escolha localmente; antes de veicular anúncios personalizados, configure uma CMP certificada pelo Google quando exigida e revise os requisitos legais aplicáveis.

Projeto de ErikrafT · https://www.erikraft.com
