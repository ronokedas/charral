# Manual Completo — Deploy no VPS Linux (Docker) + Dados Reais da B3 (Profit Pro ou MetaTrader 5)

Este manual explica passo a passo como colocar o **WDO Quant Terminal** no ar em um **VPS Linux com Docker**, protegido por **HTTPS e Token**, recebendo cotações e **SuperDOM** da B3 em tempo real pelo **Profit Pro (RTD)** ou pelo **MetaTrader 5 (MT5)** rodando no Windows.

---

## 1. Como funciona a arquitetura

Como o **MetaTrader 5** (biblioteca oficial `MetaTrader5`) e o **Profit Pro (Nelogica RTD/Excel)** rodam nativamente no **Windows**, o sistema trabalha em duas pontas seguras:

1. **VPS Linux (Docker — 24h online):** hospeda a aplicação web, o motor quantitativo, os agendamentos BRT (`07:45`, `09:00`, `10:00`, `10:30`), a coleta do Banco Central + Yahoo Finance e recebe os ticks da B3 em `POST /api/b3-tick`.
2. **Ponta Windows (seu PC durante o pregão ou uma VPS Windows):** lê os dados da sua corretora (via **MT5** ou **Profit Pro RTD**) e envia a cada ~1,5s via HTTPS (com o header secreto `X-Bridge-Token`) para o seu VPS Linux. Assim que o servidor recebe o primeiro tick, o painel atualiza automaticamente a cada **2 segundos**.

---

## 2. Subindo o Terminal no VPS Linux com Docker e HTTPS

### 2.1. Pré-requisitos no VPS Linux (Ubuntu/Debian)
```bash
sudo apt update && sudo apt install -y docker.io docker-compose-plugin caddy ufw openssl
sudo systemctl enable --now docker
```

### 2.2. Enviar os arquivos e gerar o Token Secreto
Copie a pasta `docker-fastapi/` para `/opt/wdo-terminal` no seu VPS Linux e crie o arquivo `.env`:

```bash
cd /opt/wdo-terminal
echo "BRIDGE_TOKEN=$(openssl rand -hex 32)" > .env
cat .env
```
> Guarde o valor de `BRIDGE_TOKEN` — ele será usado no script do Windows.

### 2.3. Subir o container Docker
```bash
cd /opt/wdo-terminal
docker compose up -d --build
docker compose ps
curl -s http://127.0.0.1:8000/api/health
```

### 2.4. Configurar HTTPS automático com Caddy (recomendado)
> O HTTPS é obrigatório para proteger o tráfego na internet e permitir o alerta de voz (`Web Speech API`) nos navegadores modernos.

Edite `/etc/caddy/Caddyfile` (substituindo `wdo.seudominio.com` pelo seu domínio apontando para o IP do VPS):

```caddyfile
wdo.seudominio.com {
    reverse_proxy 127.0.0.1:8000
}
```

Ative o Caddy e libere apenas as portas necessárias no firewall:
```bash
sudo ufw allow 22/tcp
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw --force enable
sudo systemctl restart caddy
```

> **Dica extra de privacidade:** se você não quiser expor o endereço da ponte na internet pública, instale o **Tailscale** no VPS Linux e no seu Windows e envie os ticks diretamente pelo IP privado Tailscale (`http://100.x.x.x:8000/api/b3-tick`).

---

## 3. Modo A — Alimentar em Tempo Real via MetaTrader 5 (MT5)

Ideal porque quase todas as corretoras brasileiras oferecem o MT5 gratuitamente com livro de ofertas (`SuperDOM`).

1. Abra o **MetaTrader 5** no Windows logado na sua corretora.
2. Na janela **Observação de Mercado**, adicione:
   - Mini Dólar vigente (ex.: `WDO$` ou contrato do mês como `WDOJ26`)
   - Dólar Cheio vigente (`DOL$` ou contrato do mês)
   - Juros DI ativo (ex.: `DI1F27`)
3. No Windows, abra o PowerShell ou CMD e instale as dependências:
   ```bat
   pip install MetaTrader5 requests
   ```
4. Configure as variáveis e rode o arquivo `mt5_rtd_bridge.py` (presente em `docker-fastapi/`):
   ```bat
   set WDO_SERVER_URL=https://wdo.seudominio.com/api/b3-tick
   set BRIDGE_TOKEN=SEU_TOKEN_GERADO_NO_VPS
   set SYMBOL_WDO=WDO$
   set SYMBOL_DOL=DOL$
   set SYMBOL_DI1=DI1F27
   set DOM_SYMBOL=DOL$
   python mt5_rtd_bridge.py
   ```
   - Use `DOM_SYMBOL=DOL$` se quiser que o **SuperDOM** do painel leia a liquidez institucional do **Dólar Cheio**, ou `DOM_SYMBOL=WDO$` para ler o book do **Mini Dólar**.

---

## 4. Modo B — Alimentar em Tempo Real via Profit Pro (Nelogica RTD + Excel)

Se você opera pelo **Profit Pro**, use o servidor **RTD** nativo do Profit para o Excel e um pequeno script Python que lê a planilha aberta em tempo real e envia ao VPS.

### 4.1. Ativar o RTD no Profit Pro
1. No Profit Pro, acesse **Ferramentas → Exportar para Excel (RTD)** (ou *Servidor RTD*) e marque a opção para habilitar exportação em tempo real.
2. Crie uma planilha no Excel (ex.: `C:\WDO_Bridge\profit_rtd.xlsx`) com a aba **`RTD`** e cole as fórmulas abaixo (ajuste o código do contrato vigente se não estiver usando série contínua, ex.: `WDOG26_F_0` / `DOLG26_F_0`):

| Célula | Campo | Fórmula Excel (Profit Pro RTD) |
|---|---|---|
| `B2` | Último WDO | `=RTD("rtdtrading.rtdserver";;"WDOFUT_F_0";"ULT")` |
| `B3` | Último DOL (Cheio) | `=RTD("rtdtrading.rtdserver";;"DOLFUT_F_0";"ULT")` |
| `B4` | Ajuste Anterior WDO | `=RTD("rtdtrading.rtdserver";;"WDOFUT_F_0";"AJS")` |
| `B5` | VWAP WDO | `=RTD("rtdtrading.rtdserver";;"WDOFUT_F_0";"VWP")` |
| `B6` | Taxa DI1 | `=RTD("rtdtrading.rtdserver";;"DI1F27_F_0";"ULT")` |
| `B7` | Melhor Compra (Preço) | `=RTD("rtdtrading.rtdserver";;"DOLFUT_F_0";"OCP")` |
| `B8` | Melhor Compra (Qtd) | `=RTD("rtdtrading.rtdserver";;"DOLFUT_F_0";"OCO")` |
| `B9` | Melhor Venda (Preço) | `=RTD("rtdtrading.rtdserver";;"DOLFUT_F_0";"OVD")` |
| `B10` | Melhor Venda (Qtd) | `=RTD("rtdtrading.rtdserver";;"DOLFUT_F_0";"OVQ")` |

> **Nota:** Caso o seu Profit Pro use separador vírgula em vez de ponto-e-vírgula, ou o nome do contrato do mês (ex.: `WDOM26_F_0`), use o menu *Exportar para Excel* do próprio Profit para copiar a sintaxe exata das células para `B2:B10`.

### 4.2. Script `profit_rtd_bridge.py` no Windows
Instale no Windows:
```bat
pip install pywin32 requests
```

Salve como `profit_rtd_bridge.py` e execute com o **Profit Pro + Excel** abertos:
```python
import os
import time
import requests
import win32com.client

SERVER_URL = os.getenv("WDO_SERVER_URL", "https://wdo.seudominio.com/api/b3-tick")
BRIDGE_TOKEN = os.getenv("BRIDGE_TOKEN", "")
SHEET_NAME = os.getenv("RTD_SHEET", "RTD")
BOOK_SYMBOL = os.getenv("DOM_SYMBOL", "DOL")


def to_float(val):
    try:
        if val is None or isinstance(val, str) and not val.strip():
            return None
        return float(str(val).replace(",", "."))
    except Exception:
        return None


def main():
    excel = win32com.client.GetActiveObject("Excel.Application")
    sheet = excel.Worksheets(SHEET_NAME)
    headers = {"Content-Type": "application/json"}
    if BRIDGE_TOKEN:
        headers["X-Bridge-Token"] = BRIDGE_TOKEN

    print(f"Profit RTD Bridge ativa -> enviando para {SERVER_URL}")
    while True:
        try:
            wdo_last = to_float(sheet.Range("B2").Value)
            dol_last = to_float(sheet.Range("B3").Value)
            ajuste = to_float(sheet.Range("B4").Value)
            vwap = to_float(sheet.Range("B5").Value)
            di1 = to_float(sheet.Range("B6").Value)
            bid_p = to_float(sheet.Range("B7").Value)
            bid_q = to_float(sheet.Range("B8").Value)
            ask_p = to_float(sheet.Range("B9").Value)
            ask_q = to_float(sheet.Range("B10").Value)

            if wdo_last and wdo_last > 1000:
                payload = {
                    "wdo_last": wdo_last,
                    "dol_last": dol_last,
                    "ajuste_anterior": ajuste,
                    "vwap": vwap,
                    "di1_rate": di1,
                    "dom_bids": [{"price": bid_p, "qty": int(bid_q)}] if bid_p and bid_q else [],
                    "dom_asks": [{"price": ask_p, "qty": int(ask_q)}] if ask_p and ask_q else [],
                    "book_symbol": BOOK_SYMBOL,
                    "source": "Profit Pro RTD",
                }
                requests.post(SERVER_URL, json=payload, headers=headers, timeout=2.5)
        except Exception as exc:
            print("Aguardando dados do Excel/Profit RTD:", exc)
        time.sleep(1.5)


if __name__ == "__main__":
    main()
```

---

## 5. Teste Rápido e Verificação

1. **Testar proteção do token (deve retornar `401` sem token e `200` com token):**
   ```bash
   curl -i -X POST https://wdo.seudominio.com/api/b3-tick \
     -H "Content-Type: application/json" \
     -H "X-Bridge-Token: SEU_TOKEN_GERADO_NO_VPS" \
     -d '{"wdo_last": 5592.5, "ajuste_anterior": 5588.0, "frp0": 22.5, "book_symbol": "DOL$", "source": "Teste Manual"}'
   ```
2. **Conferir no painel web:**
   - O botão no topo deve mudar de **Ponte B3 (MT5 / RTD)** para **`Bridge B3: 5592.5`**.
   - O SuperDOM passa a exibir **`Fonte: Ponte MT5 / RTD Ao Vivo`** e o painel atualiza a cada **2 segundos**.
3. **Ver logs do container no VPS:**
   ```bash
   docker compose logs -f --tail=100
   ```

---

## 6. PROMPT PRONTO PARA SUA IA LOCAL CONFIGURAR TUDO AUTOMATICAMENTE

Copie todo o bloco abaixo e cole na sua **IA local** (com acesso ao seu terminal/SSH do VPS e/ou máquina Windows):

```text
Você é um Engenheiro DevOps e Quant Sênior especializado em infraestrutura Docker Linux e integrações de Market Data B3 no Windows (Profit Pro RTD e MetaTrader 5).

Sua missão é configurar automaticamente o sistema "WDO Quant Terminal" (pasta `docker-fastapi/`) no meu VPS Linux online via Docker e preparar a ponte de dados em tempo real no meu Windows.

ANTES DE EXECUTAR QUALQUER COMANDO, me faça apenas 4 perguntas objetivas:
1. Qual é o domínio (ou IP) do VPS Linux e se deseja HTTPS automático com Caddy (ou rede privada Tailscale)?
2. Qual fonte de dados em tempo real da B3 eu vou usar no Windows: [A] MetaTrader 5 (MT5) ou [B] Profit Pro (Excel RTD)?
3. No SuperDOM do terminal, eu quero ler o livro de ofertas do Dólar Cheio (`DOL$`) ou do Mini Dólar (`WDO$`)?
4. Quais são os códigos atuais dos contratos na minha corretora (ex.: WDO$, DOL$, DI1F27 ou código do mês)?

Depois que eu responder, execute automaticamente as seguintes etapas sem pular validações:

ETAPA 1 — VPS LINUX (DOCKER + SEGURANÇA + HTTPS):
1. Verificar Docker e Docker Compose no VPS Linux; instalar se necessário.
2. Criar `/opt/wdo-terminal` com os arquivos de `docker-fastapi/` (`Dockerfile`, `docker-compose.yml`, `requirements.txt`, `main.py`, `data_fetcher.py`, `quant_engine.py`, `static/index.html`).
3. Gerar um `BRIDGE_TOKEN` aleatório forte (`openssl rand -hex 32`), salvar em `/opt/wdo-terminal/.env` e garantir que `docker-compose.yml` passe `BRIDGE_TOKEN=${BRIDGE_TOKEN:-}` para o container.
4. Subir com `docker compose up -d --build` e confirmar `http://127.0.0.1:8000/api/health` retornando HTTP 200.
5. Configurar proxy reverso HTTPS no Caddy (ou Nginx + Certbot) apontando para `127.0.0.1:8000`, e configurar UFW permitindo apenas portas 22, 80 e 443.
6. Testar `POST /api/b3-tick` sem o header `X-Bridge-Token` (confirmar bloqueio HTTP 401) e com o `X-Bridge-Token` correto (confirmar HTTP 200).

ETAPA 2 — PONTA WINDOWS (ESCOLHA CONFORME MINHA RESPOSTA):
- SE EU ESCOLHER [A] METATRADER 5 (MT5):
  1. Verificar Python no Windows e instalar `MetaTrader5` e `requests`.
  2. Configurar `mt5_rtd_bridge.py` com `WDO_SERVER_URL`, `BRIDGE_TOKEN`, `SYMBOL_WDO`, `SYMBOL_DOL`, `SYMBOL_DI1` e `DOM_SYMBOL` (Dólar Cheio ou Mini conforme escolhi).
  3. Criar um arquivo `iniciar_ponte_mt5.bat` para eu clicar com 2 cliques antes da abertura do pregão (08:50 BRT), definindo as variáveis de ambiente e executando o script em loop contínuo.

- SE EU ESCOLHER [B] PROFIT PRO (EXCEL RTD):
  1. Verificar Python no Windows e instalar `pywin32` e `requests`.
  2. Criar a pasta `C:\WDO_Bridge\` com o script `profit_rtd_bridge.py` configurado com `WDO_SERVER_URL`, `BRIDGE_TOKEN` e leitura da aba `RTD` do Excel aberto (`B2` WDO último, `B3` DOL último, `B4` Ajuste, `B5` VWAP, `B6` DI1, `B7:B10` melhor compra/venda).
  3. Gerar também um script auxiliar que cria/preenche automaticamente o arquivo `C:\WDO_Bridge\profit_rtd.xlsx` com as fórmulas `=RTD("rtdtrading.rtdserver";...)` correspondentes aos contratos que informei.
  4. Criar um arquivo `iniciar_ponte_profit.bat` que abre o Excel com a planilha RTD e inicia `profit_rtd_bridge.py`.

ETAPA 3 — VALIDAÇÃO FINAL:
1. Mostrar um resumo curto com: URL final do terminal, localização dos arquivos no VPS e no Windows, e status dos testes (`health`, `401 sem token`, `200 com token`).
2. Nunca exibir ou salvar senhas/tokens em arquivos públicos sem proteção nem desabilitar a verificação do `X-Bridge-Token` em produção.
```
