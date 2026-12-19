# Auditoria do portal web MHPersonal — 19/12/2026

## Escopo e evidência

Base examinada: `841bf5bb6bf4e7a9d483ec9d891143de3f061cfc` (`codex/progress-redesign-20261218`). Este documento registra achados, não alterações no produto.

- Inventário estático: 104 páginas Next.js, sendo 86 internas, 11 de acesso e 7 públicas. A checagem de links internos literais não encontrou destinos sem rota. URLs dinâmicas e ações em tempo de execução não são cobertas por essa checagem.
- Verificação estática: formulários e botões sem ação, escopo das consultas, estados de carregamento, tratamento de avaliações, navegação responsiva e `tsc --noEmit` (aprovado).
- Verificação visual no site publicado: navegação principal do aluno, páginas públicas e telas de acesso em largura móvel; portal do aluno também em largura intermediária e desktop. Nenhum formulário foi enviado e nenhum pagamento foi iniciado.
- Pendente: inspeção renderizada com conta de personal, academia e administrador; testes de gravação, sincronização web/app, permissões com dois usuários e comportamento real de cobrança. A inspeção de código não prova esses fluxos.

O inventário por rota está em `web-portal-route-inventory-2026-12-19.csv`: 7 páginas públicas, 10 de acesso e 16 internas tiveram a primeira dobra vista em largura móvel/intermediária; 1 tela de acesso foi conferida apenas pelo conteúdo do navegador; 70 rotas ainda não tiveram revisão visual. A análise estrutural automatizada foi aplicada a todas as 104 rotas. A inspeção da primeira dobra não equivale à revisão completa de cada página.

## Achados confirmados

| ID | Prioridade | Área | Evidência e efeito | Direção de correção |
| --- | --- | --- | --- | --- |
| WEB-01 | Alta | Avaliações: criação | `web-next/app/(app)/evaluations/create/page.tsx` usa `useUserScope()` como destino e pede o aluno em texto livre. Para o personal, `useUserScope()` devolve o próprio UID. A avaliação pode ser gravada fora do cadastro do aluno. | Selecionar um aluno vinculado, validar o destino e salvar em `users/{alunoUid}` com retorno de sucesso/erro. |
| WEB-02 | Alta | Avaliações: estados | `web-next/lib/services/evaluations.ts` assume `concluida` quando o status não é reconhecido; `evaluations/page.tsx` assume `pendente`; `app/page.tsx` escreve “Realizada em” para qualquer última avaliação. O site mostrou estados diferentes para o mesmo registro. | Usar um normalizador único em lista, início, detalhe e progresso; distinguir avaliação pendente, concluída e não realizada. |
| WEB-03 | Alta | Progresso | `progress/page.tsx` aceita qualquer peso numérico positivo. Na conta examinada, uma medida incompatível com o histórico produziu uma variação sem sentido. | Validar medidas antes de calcular tendências; sinalizar registros suspeitos sem apagar o dado original. |
| WEB-04 | Alta | Avaliação personalizada | `evaluations/personalizada/page.tsx` apresenta “Enviar lembrete”, “Adicionar pergunta” e “Adicionar recomendação” sem ação, e os campos não têm salvamento. `evaluations/online/page.tsx` e trechos de `evaluations/postural/page.tsx` também apresentam campos de edição sem fluxo de gravação. | Concluir os fluxos ou remover controles que prometem ações inexistentes. |
| WEB-05 | Alta | Lista de documentos do personal | `documents/upload/page.tsx` escolhe o UID do aluno para salvar; `documents/page.tsx` consulta apenas `users/{uidDoPersonal}/arquivos`. O personal pode não ver o arquivo que acabou de enviar. | Listar arquivos por aluno selecionado e manter o destino da leitura igual ao da gravação. |
| WEB-06 | Média | Listas e carregamento | `financeiro/aluno/page.tsx`, `documents/aluno/page.tsx`, `documents/page.tsx`, `admin/users/page.tsx` e páginas de Avaliações descartam `loading`/`error` de `useCollectionData`. Algumas exibem “nenhum registro” antes da primeira resposta ou após erro. A tela global “Preparando seu espaço” reapareceu entre navegações. | Mostrar dados em cache imediatamente, diferenciar atualização, vazio confirmado e falha, e reservar carregamento global para autenticação inicial. |
| WEB-07 | Média | Acesso responsivo do aluno | `AuthGate.tsx` bloqueia o aluno em largura >= 1000 px; a barra inferior de `RoleBottomNav.css` só aparece até 640 px. Em 768 px, o menu horizontal ficou comprimido. `register-aluno` promete acesso pelo computador. | Permitir desktop ou alinhar a promessa ao suporte real; criar navegação legível entre 641 e 999 px. |
| WEB-08 | Média | Agenda do aluno | Em 768 px, a grade de sete dias ultrapassou a área visível e deixou parte da semana fora da tela, com conteúdo inicial também cortado. | Adaptar a agenda a uma lista diária/semanal ou oferecer rolagem horizontal explícita e controlada. |
| WEB-09 | Média | Arquivos do aluno | `documents/aluno/page.tsx` usa texto e ações dirigidos ao personal (“Tudo que você envia...”, “Aluno selecionado”, “Enviar arquivo”). `documents/upload` também apresenta o formulário como envio do personal mesmo quando acessado como aluno. | Separar apresentação e permissões por papel; descrever claramente o que o aluno pode consultar ou enviar. |
| WEB-10 | Média | Financeiro do aluno | A tela publicada exibiu descrições com identificadores internos e `Stripe: pending`; nomes longos provocaram rolagem horizontal da página. Cobranças sem link oferecem apenas “Aguardando link do personal”. | Ocultar metadados internos, traduzir estados, limitar quebra de texto e explicar a próxima ação de pagamento. |
| WEB-11 | Média | Assinatura do aluno | `profile/subscription/page.tsx` promete “mais alunos” ao estudante e fixa a informação de créditos gratuitos em uma variável de ambiente, enquanto `AiAccessStatus` mostra o limite da conta. Na tela examinada, as duas quantidades divergiram. | Usar oferta por papel e uma única fonte para o limite de créditos mostrado ao usuário. |
| WEB-12 | Média | Controles sem efeito | `profile/language/page.tsx` tem “Salvar idioma” sem tratamento de envio; `ai/feedback/page.tsx` tem “Gerar feedback” sem ação; `evaluations/personalizada/resultado/page.tsx` tem “Salvar no perfil do aluno” sem ação. | Implementar o comportamento ou retirar o botão e explicar a indisponibilidade. |
| WEB-13 | Baixa | Feedbacks do aluno | A página mostra “Acompanhe feedbacks enviados por alunos” mesmo no perfil de aluno. O estado vazio contém apenas “Nenhum feedback encontrado”. | Adaptar título, explicação e próximo passo ao papel. |
| WEB-14 | Baixa | Versão e tema | O menu lateral mostra uma versão web, enquanto o perfil apresenta uma versão de aplicativo diferente. `app/layout.tsx` força o tema claro e grava `mh-theme=light` em cada inicialização; `ThemeToggle.tsx` existe mas não é usado. | Identificar separadamente versão web/app e decidir a política de tema antes de expor uma opção de modo escuro. |
| WEB-15 | Baixa | Treinos e início do aluno | Em 768 px, cartões de treino ficaram altos com espaço pouco aproveitado; as funções do início ficaram parcialmente fora da área visível, sem indicação clara de continuação. | Compactar cartões e usar distribuição responsiva das funções. |
| WEB-16 | Média | Tela de avaliação por papel | Uma conta de aluno conseguiu abrir diretamente `/evaluations/personalizada`, que exibe um editor voltado ao personal e IDs brutos das avaliações. Não foi testada nenhuma gravação nessa tela. | Restringir ou adaptar rotas de edição ao papel e mostrar identificadores úteis ao usuário. |
| WEB-17 | Média | Erros ao salvar | `documents/upload/page.tsx` e `evaluations/create/page.tsx` usam `try/finally` ao gravar, mas não apresentam uma mensagem quando o Firebase rejeita a operação. No upload, a mensagem de erro anterior é limpa antes da tentativa. | Capturar falhas, preservar o preenchimento e informar claramente o que não foi salvo. |
| WEB-18 | Média | Criar treino: lista de alunos | `workout/create/page.tsx` mostra alunos do cache, mas `missingStudent` bloqueia o salvamento até `studentsVerified` receber uma nova resposta do Firebase. O `catch` só mostra erro para `permission-denied`; outras falhas deixam a verificação pendente sem orientação. | Mostrar dados locais de imediato, indicar a sincronização em segundo plano e tratar todas as falhas. Validar o vínculo no momento de salvar sem deixar a tela travada. |

## Riscos ainda sem prova suficiente

- A reclamação de acesso a dados de outros alunos é prioritária. As regras locais em `firestore.rules` restringem acesso por UID e vínculo, mas não foi verificado que são as regras implantadas nem testado o caso com duas contas independentes. Não afirmar que o vazamento está corrigido.
- As páginas internas de personal, academia e administrador passaram apenas pela inspeção de código. É preciso abrir cada área com o papel correspondente para avaliar hierarquia visual, vazios, erros e ações no navegador.
- O inventário de rotas e o `tsc` aprovado não comprovam qualidade visual, gravação no Firebase ou pagamento real.

## Pontos de design nos prints enviados, a confirmar na sessão atual

- Na captura da ficha do aluno em desktop estreito, a barra lateral ocupa muito espaço, o nome do aluno quebra em várias linhas, o texto de status fica em coluna estreita e os botões disputam a mesma faixa. A conta e o nome no cabeçalho também aparecem cortados. O CSS atual contém uma mudança de layout até 900 px; portanto a captura não prova que o defeito ainda existe na publicação atual.
- Na captura da página inicial do personal no celular, o cartão de apresentação consome grande parte da primeira tela, repete acesso a notificações e perfil e deixa pouco espaço para o resumo. O chat flutuante e a barra inferior competem com o conteúdo. A tela precisa ser revista ao vivo no tamanho do aparelho antes de fechar a prioridade de correção.
- Na captura da criação de treino, há um vão entre exercícios e não fica claro a qual exercício pertencem as séries. O código atual de `WorkoutComposer.tsx` coloca uma linha numerada para cada série dentro do cartão do exercício; falta confirmar no portal publicado, em celular real, se o espaçamento, os campos e a barra inferior ficaram legíveis.

## Ordem de trabalho sugerida

1. **Integridade e acesso:** validar as regras implantadas e o isolamento entre alunos; corrigir destino da avaliação e leitura de documentos; unificar status e impedir indicadores inválidos.
2. **Fluxos principais:** revisar com conta de personal Alunos, criação/edição de Treinos, Avaliações, Agenda, Documentos e Financeiro; concluir controles sem ação e estados de erro/carregamento.
3. **Experiência por tamanho e papel:** corrigir menu entre 641 e 999 px, agenda, financeiro, conteúdo dirigido ao papel, Assinatura e apresentação de Treinos; verificar claro/escuro em celular e desktop.
4. **Cobertura restante:** percorrer as telas de academia e administrador, inclusive dados vazios e populados, registrar achados por rota e repetir a revisão no site publicado após qualquer correção.

Critério para encerrar a auditoria: cada rota deve ter resultado visual por papel e tamanho relevante, e cada fluxo que lê ou grava dados deve ter evidência de vazio, carregamento, erro e sucesso. O estado atual não cumpre esse critério.
