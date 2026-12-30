// IDs padrao publicos de catalogo da planilha modelo (somente categorias, subcategorias,
// formas de pagamento e status - nenhum dado pessoal de contas, cartoes ou pessoas).
export const SHEET_CATEGORY_IDS: Record<string, string> = {
  "CAT001": "Alimentacao",
  "CAT002": "Mercado",
  "CAT003": "Transporte",
  "CAT004": "Moradia",
  "CAT005": "Saude",
  "CAT006": "Compras",
  "CAT007": "Assinaturas",
  "CAT008": "Educacao",
  "CAT009": "Lazer",
  "CAT010": "Financeiro",
  "CAT011": "Receitas",
  "CAT012": "Investimentos",
  "CAT013": "Transferencias",
  "CAT014": "Trabalho",
  "CAT015": "Diversos",
  "CAT016": "Eletronicos",
  "CAT017": "Lazer e Restaurantes"
}

export const SHEET_PAYMENT_IDS: Record<string, string> = {
  "PAG001": "Pix",
  "PAG002": "Cartao de Debito",
  "PAG003": "Cartao de Credito",
  "PAG004": "Dinheiro",
  "PAG005": "Transferencia",
  "PAG006": "Debito Automatico",
  "PAG007": "Rendimento Automatico",
  "PAG008": "Recebidos"
}

export const SHEET_STATUS_IDS: Record<string, string> = {
  "ST001": "Pago",
  "ST002": "Cancelado",
  "ST003": "Recebido",
  "ST004": "Pendente",
  "ST005": "Devendo"
}

export const SHEET_SUBCATEGORY_IDS: Record<string, readonly [string, string]> = {
  "SUB001": [
    "CAT001",
    "Marmita"
  ],
  "SUB002": [
    "CAT001",
    "Restaurante"
  ],
  "SUB003": [
    "CAT001",
    "Delivery"
  ],
  "SUB004": [
    "CAT001",
    "Bebidas"
  ],
  "SUB005": [
    "CAT001",
    "Pizza"
  ],
  "SUB006": [
    "CAT001",
    "Pao"
  ],
  "SUB020": [
    "CAT002",
    "Supermercado"
  ],
  "SUB021": [
    "CAT002",
    "Mercadinho"
  ],
  "SUB022": [
    "CAT002",
    "Atacado"
  ],
  "SUB023": [
    "CAT002",
    "Hortifruti"
  ],
  "SUB024": [
    "CAT002",
    "Açougue"
  ],
  "SUB030": [
    "CAT003",
    "Uber"
  ],
  "SUB031": [
    "CAT003",
    "Combustivel"
  ],
  "SUB032": [
    "CAT003",
    "Oficina"
  ],
  "SUB033": [
    "CAT003",
    "Peças"
  ],
  "SUB034": [
    "CAT003",
    "Moto"
  ],
  "SUB040": [
    "CAT004",
    "Aluguel"
  ],
  "SUB041": [
    "CAT004",
    "Condominio"
  ],
  "SUB042": [
    "CAT004",
    "Energia"
  ],
  "SUB043": [
    "CAT004",
    "Agua"
  ],
  "SUB044": [
    "CAT004",
    "Internet"
  ],
  "SUB045": [
    "CAT004",
    "Construcao"
  ],
  "SUB046": [
    "CAT004",
    "Ferragens"
  ],
  "SUB047": [
    "CAT004",
    "Materiais Hidraulicos"
  ],
  "SUB050": [
    "CAT005",
    "Farmacia"
  ],
  "SUB051": [
    "CAT005",
    "Plano de Saude"
  ],
  "SUB052": [
    "CAT005",
    "Consulta"
  ],
  "SUB060": [
    "CAT006",
    "Amazon"
  ],
  "SUB061": [
    "CAT006",
    "Mercado Livre"
  ],
  "SUB062": [
    "CAT006",
    "Shopee"
  ],
  "SUB063": [
    "CAT006",
    "KaBuM"
  ],
  "SUB064": [
    "CAT006",
    "Roupas"
  ],
  "SUB065": [
    "CAT006",
    "Eletronicos"
  ],
  "SUB066": [
    "CAT006",
    "AliExpress"
  ],
  "SUB067": [
    "CAT006",
    "Magazine Luiza"
  ],
  "SUB068": [
    "CAT006",
    "Casas Bahia"
  ],
  "SUB069": [
    "CAT006",
    "Outros"
  ],
  "SUB070": [
    "CAT007",
    "Prime Video"
  ],
  "SUB071": [
    "CAT007",
    "Crunchyroll"
  ],
  "SUB072": [
    "CAT007",
    "Meli Plus"
  ],
  "SUB073": [
    "CAT007",
    "Creditos"
  ],
  "SUB074": [
    "CAT007",
    "Netflix"
  ],
  "SUB075": [
    "CAT007",
    "Servicos Digitais"
  ],
  "SUB080": [
    "CAT008",
    "Cursos"
  ],
  "SUB081": [
    "CAT008",
    "Faculdade"
  ],
  "SUB082": [
    "CAT008",
    "Livros"
  ],
  "SUB090": [
    "CAT009",
    "Steam"
  ],
  "SUB091": [
    "CAT009",
    "Jogos"
  ],
  "SUB092": [
    "CAT009",
    "Cinema"
  ],
  "SUB093": [
    "CAT009",
    "Eventos"
  ],
  "SUB094": [
    "CAT009",
    "Passeios"
  ],
  "SUB095": [
    "CAT009",
    "Viagens"
  ],
  "SUB100": [
    "CAT010",
    "Pagamento de Cartao"
  ],
  "SUB101": [
    "CAT010",
    "Emprestimo"
  ],
  "SUB102": [
    "CAT010",
    "Tarifas"
  ],
  "SUB103": [
    "CAT010",
    "Pagamento de Cartao"
  ],
  "SUB110": [
    "CAT011",
    "Salario"
  ],
  "SUB111": [
    "CAT011",
    "Bolsa"
  ],
  "SUB112": [
    "CAT011",
    "PIX Recebido"
  ],
  "SUB113": [
    "CAT011",
    "Cartoes pm"
  ],
  "SUB115": [
    "CAT011",
    "Valores de casa"
  ],
  "SUB121": [
    "CAT012",
    "Reserva de Oportunidade"
  ],
  "SUB122": [
    "CAT012",
    "FIIs"
  ],
  "SUB123": [
    "CAT012",
    "Acoes"
  ],
  "SUB124": [
    "CAT012",
    "Renda Fixa"
  ],
  "SUB130": [
    "CAT013",
    "Pix Enviado"
  ],
  "SUB131": [
    "CAT013",
    "Nubank"
  ],
  "SUB132": [
    "CAT013",
    "Mercado Pago"
  ],
  "SUB133": [
    "CAT013",
    "Banco do Brasil"
  ],
  "SUB140": [
    "CAT014",
    "Cliente"
  ],
  "SUB141": [
    "CAT014",
    "Fornecedor"
  ],
  "SUB150": [
    "CAT015",
    "Diversos"
  ],
  "SUB160": [
    "CAT016",
    "Upgrades"
  ]
}
