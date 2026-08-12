const express = require('express');
const axios = require('axios');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 8080;

// Cole a sua URL do Google Apps Script aqui:
const SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbzbVBmd8A20KTIFeoEU688CxsEBDM81mu4tSwLbsYLks9_9xkRHTveNzOnp_aOejOrSug/exec';

let cache = { pecas: [], aplicacoes: [], concorrentes: [] };

// Função para padronizar as colunas da planilha (remove espaços fantasmas e maiúsculas)
function limparChaves(array) {
    if (!array || !Array.isArray(array)) return [];
    return array.map(obj => {
        let novoObj = {};
        for (let chave in obj) {
            let chaveLimpa = chave.toString().toLowerCase().trim();
            novoObj[chaveLimpa] = obj[chave];
        }
        return novoObj;
    });
}

async function sincronizarPlanilha() {
    console.log("⏳ Baixando dados da planilha... Aguarde.");
    try {
        const [resPecas, resAplicacoes, resConcorrentes] = await Promise.all([
            axios.get(`${SCRIPT_URL}?sheet=pecas`),
            axios.get(`${SCRIPT_URL}?sheet=aplicacoes`),
            axios.get(`${SCRIPT_URL}?sheet=concorrentes`)
        ]);

        // Limpa todas as colunas para evitar o bug de espaço em branco no cabeçalho do Sheets
        const pecasRaw = limparChaves(resPecas.data);
        cache.aplicacoes = limparChaves(resAplicacoes.data);
        cache.concorrentes = limparChaves(resConcorrentes.data);

        cache.pecas = pecasRaw.map(peca => {
            // Se a planilha estiver vazia em algum campo, garante que seja undefined
            if (!peca.sku) return null;

            // Força o SKU a ser texto limpo
            peca.sku = String(peca.sku).trim();

            const convs = cache.concorrentes.filter(c => c.sku && String(c.sku).trim() === peca.sku);
            const codigos = convs.map(c => c.pn_competidor).join(' ');

            const apps = cache.aplicacoes.filter(a => a.sku && String(a.sku).trim() === peca.sku);
            const carros = apps.map(a => `${a.marca || ''} ${a.modelo || ''}`).join(' ');

            peca.termos_ocultos = `${peca.codigo_oem || ''} ${codigos} ${carros}`.toLowerCase();
            peca.apps_embutidas = apps;
            return peca;
        }).filter(p => p !== null); // Remove linhas vazias

        console.log(`✅ Sincronização concluída! ${cache.pecas.length} peças prontas para busca.`);
    } catch (error) {
        console.error("❌ Erro ao baixar dados. Verifique a URL do Apps Script.");
    }
}

sincronizarPlanilha();

app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/pecas', (req, res) => res.json(cache.pecas));

app.get('/api/pecas/:sku/aplicacoes', (req, res) => {
    const sku = String(req.params.sku).trim();
    const aplicacoes = cache.aplicacoes.filter(a => a.sku && String(a.sku).trim() === sku);
    res.json(aplicacoes);
});

app.get('/api/pecas/:sku/concorrentes', (req, res) => {
    const sku = String(req.params.sku).trim();
    const concorrentes = cache.concorrentes.filter(c => c.sku && String(c.sku).trim() === sku);
    res.json(concorrentes);
});

app.get('/api/pecas/:sku/relacionadas', (req, res) => {
    const skuOriginal = String(req.params.sku).trim();
    
    const appsDaPeca = cache.aplicacoes.filter(a => a.sku && String(a.sku).trim() === skuOriginal);
    if (appsDaPeca.length === 0) return res.json([]);

    const carrosCompativeis = new Set(appsDaPeca.map(a => `${a.marca || ''} ${a.modelo || ''}`.toUpperCase().trim()));

    const peçasRelacionadas = [];
    
    cache.pecas.forEach(peca => {
        if (peca.sku === skuOriginal) return;
        
        let temCarroEmComum = false;
        
        if (peca.apps_embutidas) {
            for (let i = 0; i < peca.apps_embutidas.length; i++) {
                const app = peca.apps_embutidas[i];
                const carroDestaPeca = `${app.marca || ''} ${app.modelo || ''}`.toUpperCase().trim();
                
                // Ignora se o carro estiver vazio
                if (carroDestaPeca.length > 2 && carrosCompativeis.has(carroDestaPeca)) {
                    temCarroEmComum = true;
                    break;
                }
            }
        }
        
        if (temCarroEmComum) {
            peçasRelacionadas.push({ sku: peca.sku, nome: peca.nome, descricao: peca.descricao });
        }
    });

    res.json(peçasRelacionadas.slice(0, 30));
});

app.listen(PORT, () => console.log(`🚀 Servidor rodando na porta ${PORT}`));