require("dotenv").config();
console.log("TOKEN:", process.env.TOKEN_MELHOR_ENVIO);
const express = require("express");
const axios = require("axios");
const cors = require("cors");
const admin = require("firebase-admin");

const serviceAccount = require("./serviceAccountKey.json"); // caminho para o JSON

admin.initializeApp({
  credential: admin.credential.cert(serviceAccount),
  databaseURL: "https://lojajuliacaio-default-rtdb.firebaseio.com" // substitua pelo seu databaseURL
});

const app = express();

app.use(cors());
app.use(express.json());

const TOKEN = process.env.TOKEN_MELHOR_ENVIO_TOKEN;

const CEP_REMETENTE = "37270000";
const PORT = process.env.PORT || 3001; // ✅ Corrigido aqui


app.get("/", (req, res) => {
  res.send("API de Frete funcionando 🚀");
});

app.post("/calcular-frete", async (req, res) => {

  try {

    const { cep_destino, peso, altura, largura, comprimento } = req.body;

    console.log("📦 Calculando frete...");
    console.log("Origem:", CEP_REMETENTE);
    console.log("Destino:", cep_destino);

    const payload = {
      from: {
        postal_code: CEP_REMETENTE
      },
      to: {
        postal_code: cep_destino
      },
        services: "1,2", // SOMENTE CORREIOS

      packages: [
        {
          weight: peso || 1,
          width: largura || 15,
          height: altura || 10,
          length: comprimento || 20
        }
      ]
    };

    console.log("Payload enviado:");
    console.log(payload);

    const response = await axios.post(
      "https://sandbox.melhorenvio.com.br/api/v2/me/shipment/calculate",
      payload,
      {
        headers: {
          Authorization: `Bearer ${TOKEN}`,
          Accept: "application/json",
          "Content-Type": "application/json"
        },
        timeout:10000
      }
    );

    console.log("Resposta da API:");
    console.log(response.data);

    let fretes = [];

    if (Array.isArray(response.data)) {
      fretes = response.data.map(f => ({
        nome: f.name,
        valor: f.price,
        prazo: f.delivery_time
      }));
    }

    res.json(fretes);

  } catch (error) {

    console.log("🔥 ERRO REAL:");

    if (error.response) {
      console.log(error.response.data);
    } else {
      console.log(error.message);
    }

    res.status(500).json({
      erro: "Erro ao calcular frete"
    });

  }

});

app.listen(3000, () => {
  console.log("🚀 Servidor rodando em http://localhost:3000");
});


app.post("/gerar-etiqueta", async (req, res) => {
  try {
    const { pedidoId } = req.body;
    if (!pedidoId) return res.status(400).json({ error: "pedidoId é obrigatório" });

    const snapshot = await admin.database().ref("Pedidos/" + pedidoId).get();
    if (!snapshot.exists()) return res.status(404).json({ error: "Pedido não encontrado" });

    const pedido = snapshot.val();

    const body = {
      from: {
        name: "Minha Loja",
        email: "contato@lojavirtual.com",
        phone: "31999999999",
        zipcode: "37270000",
        street: "Rua Exemplo",
        number: "100",
        complement: "",
        neighborhood: "Centro",
        city: "Cidade",
        state: "MG"
      },
      to: {
        name: pedido.cliente.nome || "Cliente",
        email: "cliente@email.com",
        phone: "31988888888",
        zipcode: pedido.endereco.cep.replace("-", ""),
        street: pedido.endereco.rua,
        number: pedido.endereco.numero,
        complement: pedido.endereco.complemento || "",
        neighborhood: pedido.endereco.bairro,
        city: pedido.endereco.cidade,
        state: "MG"
      },
      products: pedido.produtos.map(p => ({
        name: p.nome,
        quantity: p.quantidade,
        weight: 0.5,
        length: 20,
        height: 5,
        width: 15
      })),
      service: pedido.frete.tipo,
      insurance: 0
    };

    // 1️⃣ Criar envio
    const createResponse = await axios.post(
      "https://sandbox.melhorenvio.com.br/api/v2/me/shipment_orders",
      body,
      {
        headers: {
          Authorization: `Bearer ${TOKEN}`,
          "Content-Type": "application/json",
          "User-Agent": "MinhaAplicacao (suporte@minhaempresa.com)"
        }
      }
    );

    const shipmentId = createResponse.data.id;
    if (!shipmentId) throw new Error("Não foi possível criar o envio");

    // 2️⃣ Gerar etiqueta
    await axios.post(
      "https://sandbox.melhorenvio.com.br/api/v2/me/shipment/generate",
      { orders: [shipmentId.toString()] },
      {
        headers: {
          Authorization: `Bearer ${TOKEN}`,
          "Content-Type": "application/json",
          "User-Agent": "MinhaAplicacao (suporte@minhaempresa.com)"
        }
      }
    );

    // 3️⃣ Buscar PDF da etiqueta (retry automático)
    let labelUrl = null;
    const maxRetries = 5;
    const delay = 2000;

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        const labelResponse = await axios.get(
          `https://sandbox.melhorenvio.com.br/api/v2/me/shipment_orders/${shipmentId}/print`,
          {
            headers: {
              Authorization: `Bearer ${TOKEN}`,
              Accept: "application/json"
            }
          }
        );

        labelUrl = labelResponse.data.pdf;
        if (labelUrl) break;

      } catch (err) {
        if (attempt === maxRetries) throw err;
        await sleep(delay);
      }
    }

    if (!labelUrl) throw new Error("Etiqueta não disponível");

    return res.json({ shipmentId, label_url: labelUrl });

  } catch (error) {
    console.error("Erro gerar etiqueta:", error.response?.data || error.message);
    res.status(500).json({ error: "Erro ao gerar etiqueta" });
  }
});

/// --- START SERVER ---
app.listen(PORT, () => console.log(`Servidor rodando em http://localhost:3001`));