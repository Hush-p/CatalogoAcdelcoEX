const express = require('express');
const axios = require('axios');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 8080;

// Cole a sua URL do Google Apps Script aqui:
const SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbzbVBmd8A20KTIFeoEU688CxsEBDM81mu4tSwLbsYLks9_9xkRHTveNzOnp_aOejOrSug/exec';

let cache = { pecas: [], aplicacoes: [], concorrentes: [] };
let isSincronizando = false; 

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

async function garantirDados() {
    if (cache.pecas.length > 0) return true;
    
    if (isSincronizando) {
        while(isSincronizando) {
            await new Promise(resolve => setTimeout(resolve, 500));
        }
        return true;
    }

    isSincronizando = true;
    console.log("⏳ Cloud Run: Baixando dados da planilha...");
    
    try {
        const [resPecas, resAplicacoes, resConcorrentes] = await Promise.all([
            axios.get(`${SCRIPT_URL}?sheet=pecas`),
            axios.get(`${SCRIPT_URL}?sheet=aplicacoes`),
            axios.get(`${SCRIPT_URL}?sheet=concorrentes`)
        ]);

        const pecasRaw = limparChaves(resPecas.data);
        cache.aplicacoes = limparChaves(resAplicacoes.data);
        cache.concorrentes = limparChaves(resConcorrentes.data);

        cache.pecas = pecasRaw.map(peca => {
            if (!peca.sku) return null;
            peca.sku = String(peca.sku).trim();

            const convs = cache.concorrentes.filter(c => c.sku && String(c.sku).trim() === peca.sku);
            
            // MÁGICA DOS CONCORRENTES: Cria variações (ex: SYL, 4082, SYL4082, SYL 4082)
            const codigos = convs.map(c => {
                const marca = String(c.competidor || '').trim();
                const pn = String(c.pn_competidor || '').trim();
                const pnSemEspaco = pn.replace(/\s+/g, '');
                const pnLimpo = pn.replace(/[\s\-.\/]+/g, '');
                return `${marca} ${pn} ${pnSemEspaco} ${marca}${pnSemEspaco}`;
            }).join(' ');

            const apps = cache.aplicacoes.filter(a => a.sku && String(a.sku).trim() === peca.sku);
            const carros = apps.map(a => `${a.marca || ''} ${a.modelo || ''}`).join(' ');

            peca.termos_ocultos = `${peca.codigo_oem || ''} ${codigos} ${carros}`.toLowerCase();
            peca.apps_embutidas = apps;
            return peca;
        }).filter(p => p !== null);

        console.log(`✅ Sincronização concluída! ${cache.pecas.length} peças prontas.`);
    } catch (error) {
        console.error("❌ Erro ao baixar dados:", error.message);
    } finally {
        isSincronizando = false;
    }
    
    return true;
}

app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/pecas', async (req, res) => {
    await garantirDados();
    res.json(cache.pecas);
});

app.get('/api/pecas/:sku/aplicacoes', async (req, res) => {
    await garantirDados();
    const sku = String(req.params.sku).trim();
    const aplicacoes = cache.aplicacoes.filter(a => a.sku && String(a.sku).trim() === sku);
    res.json(aplicacoes);
});

app.get('/api/pecas/:sku/concorrentes', async (req, res) => {
    await garantirDados();
    const sku = String(req.params.sku).trim();
    const concorrentes = cache.concorrentes.filter(c => c.sku && String(c.sku).trim() === sku);
    res.json(concorrentes);
});

app.get('/api/pecas/:sku/relacionadas', async (req, res) => {
    await garantirDados();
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

app.listen(PORT, () => console.log(`🚀 Servidor Cloud Run rodando na porta ${PORT}`));