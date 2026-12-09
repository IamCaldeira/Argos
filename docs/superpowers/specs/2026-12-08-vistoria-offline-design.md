# Vistoria de Patrimônio: versão offline (desenho para aprovação)

Data: 08/12/2026 · Situação: **aprovado em 08/12/2026**, com o ajuste da seção 3.1

Os itens marcados com **(proposta)** são decisões sugeridas, que ainda não foram confirmadas pelo Departamento.

## 1. Objetivo

Permitir que o Departamento de Patrimônio vistorie os bens móveis de todas as unidades da Prefeitura de Caldeira de Minas com o celular, sem internet, e receba no fim um relatório fácil de lançar no sistema patrimonial (que não importa arquivos).

**Dará errado, mesmo funcionando, se:** alguma leitura se perder; o relatório apontar como sumido um bem que foi achado em outra unidade; ou o lançamento no sistema der mais trabalho do que a vistoria em papel.

**Fora do escopo:** gravar direto no sistema patrimonial; login com senha; troca de dados entre celulares durante a vistoria; iPhone.

## 2. Rotina de trabalho

1. No Departamento, gera-se no sistema patrimonial o relatório "Itens por Placa - Completa" e envia-se o PDF no computador.
2. O celular lê o QR code do computador e baixa a base da prefeitura inteira.
3. Na unidade, sem internet, o servidor escolhe a localização e vistoria. Pode fazer várias no mesmo dia.
4. De volta ao Departamento, o celular envia tudo ao computador.
5. O computador junta o que veio de todos os celulares e gera os relatórios.

## 3. Base de bens (computador)

- Lê o PDF (um bem por página) com todos os campos da ficha. O campo de convênio chama-se **Convênio/Recurso Financeiro**. A descrição fica completa, sem separar dados.
- Cada bem é identificado pelo **código do sistema**. Enviar um novo relatório **acrescenta e atualiza**, sem duplicar e sem apagar leituras.
- A quantidade lida é conferida com o "Total de itens Cadastrados" da última página. Se não bater, o envio é recusado.
- **(proposta)** Dois tipos de envio: **mensal** (só aquisições do mês) e **completo** (base inteira). Só o completo atualiza transferências e baixas: bens ausentes nele são marcados como baixados, após confirmação na tela. A baixa vale só para as secretarias presentes no arquivo (primeiro número da localização, como `01`), para que um relatório de uma secretaria não dê baixa nas outras.
- **(proposta)** Cópia de segurança automática antes de cada envio ou recebimento.

### 3.1 Pendências visíveis na dashboard

Gerar o relatório geral é possível, mas demora e **não é o foco agora**. A tela inicial do computador mostra um **aviso grande** com o que está pendente de verificar:

- Enviar o relatório completo (geral). Até lá, transferências e baixas de bens antigos podem estar desatualizadas. O aviso some desta lista quando um envio completo for feito.
- Confirmar se há Wi-Fi no Departamento para o celular alcançar o computador.
- Testar a leitura de placas reais com o celular.

Os dois últimos são marcados como resolvidos pela própria tela.

## 4. Aplicativo no celular (APK)

### Sincronização

- O QR code leva o endereço do computador e uma chave de acesso. Celular e computador precisam estar na mesma rede local; não precisa de internet.
- Sincronizar de novo troca a base, mas **nunca apaga o que ainda não foi enviado**.
- **(proposta)** Se o Wi-Fi falhar, o aplicativo salva um arquivo que pode ser copiado por cabo e carregado no computador.

### Início do dia

- Informar os nomes da dupla (fica registrado em cada leitura, com data, hora e unidade).
- **(proposta)** Informar o intervalo de placas novas que a dupla levou. O aplicativo avisa se a placa usada estiver fora dele.

### Vistoria

Câmera sempre ligada, com um card sobre ela mostrando o número lido:

| Card                   | Situação                                            |
| ---------------------- | --------------------------------------------------- |
| Verde                  | bem da unidade                                      |
| Verde, "Reencontrado!" | bem que estava em uma localização "Não Encontrados" |
| Amarelo                | bem de outra unidade (mostra qual); é contabilizado |
| Amarelo                | placa sem cadastro; oferece cadastrar               |
| Vermelho               | não conseguiu ler; permite digitar o número         |

- Após a leitura, um toque confirma ou altera o **estado de conservação**. Não é obrigatório.
- Placas de veículos (letras e números) podem ser digitadas.
- Lista de pendentes, lidos e cadastrados, com busca. Leituras podem ser excluídas.
- Situação da unidade: **não iniciada, em andamento, concluída**.
- **(proposta)** Campo opcional "sala/ambiente", que fica valendo até ser trocado.

### Item novo e substituição de placa

- Obrigatório: placa (lida ou digitada) e descrição.
- Opcional: foto, estado de conservação, classificação, nº da NF, fornecedor, observações.
- Na substituição, busca o bem antigo primeiro na unidade e depois na prefeitura inteira. Se for de outra unidade, entra também como transferência.
- Não permite usar uma placa nova que já exista na base ou no celular.

## 5. Trabalho em duplas

- **Uma dupla usa um celular:** uma pessoa lê, a outra cola placas e anota.
- **Duas duplas na mesma unidade:** cada uma fica com salas diferentes. O computador junta tudo no fim do dia; a mesma placa lida duas vezes conta uma só.
- Os celulares **não se enxergam** durante a vistoria, então a lista de pendentes mostra só o que falta para aquele celular.
- Com duas duplas, a unidade só é concluída **no computador**, depois que os dois celulares enviarem.
- Conflitos (mesma placa nova para dois bens, ou o mesmo bem substituído duas vezes) aparecem numa lista para o Departamento decidir.

## 6. Relatórios (computador)

As vistorias são agrupadas em um **inventário** (por exemplo, "Inventário 2027"). "Não encontrado" só vale depois que a unidade é concluída, e nunca para um bem lido em qualquer outra unidade.

1. **Roteiro de lançamento**, para digitar no sistema em outro computador, em Excel e PDF, separado por ação e com uma coluna "Lançado":
   - Transferências (bem, de onde, para onde)
   - Cadastros novos
   - Substituições de placa (da antiga para a nova)
   - Alterações de estado de conservação
   - Não encontrados (a mover para "Não Encontrados" do setor)
   - Reencontrados (a retirar de "Não Encontrados")
2. **Relatório da unidade:** conferidos, não encontrados, de outra unidade (especificando qual), novos e substituídos.
3. **Termo de vistoria** em PDF, para o responsável da unidade assinar.
4. **Painel:** andamento de todas as unidades.
5. **Comparação** com o inventário anterior.

Cada linha traz o código do sistema, a placa, a descrição e os códigos reduzidos de localização e classificação.

## 7. Caminhos considerados para o APK

| Caminho                             | Vantagem                                                               | Desvantagem                             |
| ----------------------------------- | ---------------------------------------------------------------------- | --------------------------------------- |
| **Capacitor (escolhido, proposta)** | aproveita o JavaScript e as regras já testadas; leitor nativo (ML Kit) | tela um pouco menos fluida que a nativa |
| React Native                        | interface mais nativa                                                  | exige refazer as telas                  |
| Kotlin nativo                       | melhor desempenho da câmera                                            | sai do JavaScript e refaz tudo          |

O computador continua em Node.js, aberto no navegador, guardando os dados em um banco local (SQLite). **(proposta)** A comunicação na rede local usa a chave do QR code, mas **sem criptografia**; use só na rede do Departamento.

## 8. Entregas, na ordem

Cada uma pode ser testada antes da próxima.

1. **Base no computador:** envio do PDF, atualização e consulta.
2. **APK:** sincronização, vistoria offline e envio. Primeiro teste: ler placas reais no seu celular.
3. **Relatórios:** roteiro de lançamento, relatório da unidade e termo.
4. **Acompanhamento:** painel e comparação entre inventários.

## 9. A critério de quem programar

Telas e organização do código, formato do arquivo de sincronização, compressão das fotos e versão mínima do Android.
