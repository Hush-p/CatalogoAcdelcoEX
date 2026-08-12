const express = require('express');
const axios = require('axios');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 8080;

// Cole a sua URL do Google Apps Script aqui:
const SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbzbVBmd8A20KTIFeoEU688CxsEBDM81mu4tSwLbsYLks9_9xkRHTveNzOnp_aOejOrSug/exec';

let cache = { pecas: [], aplicacoes: [], concorrentes: [] };

async function sincronizarPlanilha() {
    console.log("⏳ Baixando dados da planilha... Aguarde.");
    try {
        const [resPecas, resAplicacoes, resConcorrentes] = await Promise.all([
            axios.get(`${SCRIPT_URL}?sheet=pecas`),
            axios.get(`${SCRIPT_URL}?sheet=aplicacoes`),
            axios.get(`${SCRIPT_URL}?sheet=concorrentes`)
        ]);

        const pecasRaw = resPecas.data || [];
        cache.aplicacoes = resAplicacoes.data || [];
        cache.concorrentes = resConcorrentes.data || [];

        cache.pecas = pecasRaw.map(peca => {
            const convs = cache.concorrentes.filter(c => String(c.sku).trim() === String(peca.sku).trim());
            const codigos = convs.map(c => c.pn_competidor).join(' ');

            const apps = cache.aplicacoes.filter(a => String(a.sku).trim() === String(peca.sku).trim());
            const carros = apps.map(a => `${a.marca} ${a.modelo}`).join(' ');

            peca.termos_ocultos = `${peca.codigo_oem || ''} ${codigos} ${carros}`.toLowerCase();
            peca.apps_embutidas = apps;
            return peca;
        });

        console.log(`✅ Sincronização concluída! Catálogo inteligente pronto.`);
    } catch (error) {
        console.error("❌ Erro ao baixar dados. Verifique a URL do Apps Script.");
    }
}

sincronizarPlanilha();

app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/pecas', (req, res) => res.json(cache.pecas));

app.get('/api/pecas/:sku/aplicacoes', (req, res) => {
    const aplicacoes = cache.aplicacoes.filter(a => String(a.sku).trim() === String(req.params.sku).trim());
    res.json(aplicacoes);
});

app.get('/api/pecas/:sku/concorrentes', (req, res) => {
    const concorrentes = cache.concorrentes.filter(c => String(c.sku).trim() === String(req.params.sku).trim());
    res.json(concorrentes);
});

// NOVA ROTA: Cruzamento Inteligente de Peças Relacionadas
app.get('/api/pecas/:sku/relacionadas', (req, res) => {
    const skuOriginal = String(req.params.sku).trim();
    
    // 1. Descobrir os carros (marca/modelo) em que essa peça serve
    const appsDaPeca = cache.aplicacoes.filter(a => String(a.sku).trim() === skuOriginal);
    if (appsDaPeca.length === 0) return res.json([]);

    // Extraímos apenas os nomes dos carros (Ex: "CHEVROLET AGILE") para ficar leve
    const carrosCompativeis = new Set(appsDaPeca.map(a => `${a.marca} ${a.modelo}`.toUpperCase()));

    // 2. Procurar outras peças no catálogo que sirvam para pelo menos 1 desses carros
    const peçasRelacionadas = [];
    
    cache.pecas.forEach(peca => {
        // Ignora a própria peça que o cliente já está olhando
        if (String(peca.sku).trim() === skuOriginal) return;
        
        let temCarroEmComum = false;
        
        if (peca.apps_embutidas) {
            for (let i = 0; i < peca.apps_embutidas.length; i++) {
                const carroDestaPeca = `${peca.apps_embutidas[i].marca} ${peca.apps_embutidas[i].modelo}`.toUpperCase();
                if (carrosCompativeis.has(carroDestaPeca)) {
                    temCarroEmComum = true;
                    break;
                }
            }
        }
        
        if (temCarroEmComum) {
            // Guarda apenas informações essenciais para o modal
            peçasRelacionadas.push({
                sku: peca.sku,
                nome: peca.nome,
                descricao: peca.descricao
            });
        }
    });

    // Como pode haver milhares (ex: todas as peças do Onix), retornamos as 30 primeiras sorteadas
    res.json(peçasRelacionadas.slice(0, 30));
});

app.listen(PORT, () => console.log(`🚀 Servidor rodando na porta ${PORT}`));