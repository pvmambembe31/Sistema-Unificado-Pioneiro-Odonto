"""Financial ledger views. Amounts are stored and aggregated in cents."""

from collections import defaultdict
from datetime import date


# The category defines the cash direction and whether it affects operating results.
CATEGORIES = {
 'equipment_sale': ('Venda de equipamento', 'Receita', True),
 'contract_service': ('Contrato de serviços', 'Receita', True),
 'service': ('Serviços e manutenção', 'Receita', True),
 'other_income': ('Outras receitas', 'Receita', True),
 'resale_purchase': ('Compra para revenda', 'Despesa', False),
 'own_equipment': ('Equipamento para uso da Pioneiro', 'Despesa', False),
 'direct_cost': ('Custo direto de serviço', 'Despesa', True),
 'operating_expense': ('Despesa operacional', 'Despesa', True),
 'other_expense': ('Outras despesas', 'Despesa', True),
}
EQUIPMENT_CATEGORIES = {'equipment_sale', 'resale_purchase', 'own_equipment'}


def validate_entry(entry):
 if entry['type'] not in ('Receita', 'Despesa') or entry['status'] not in ('Pendente', 'Pago'):
  raise ValueError('Selecione um tipo e uma situação válidos.')
 category = entry.get('category')
 if category:
  if category not in CATEGORIES or CATEGORIES[category][1] != entry['type']:
   raise ValueError('A categoria precisa corresponder ao tipo do lançamento.')
  if category in EQUIPMENT_CATEGORIES and not entry.get('equipment'):
   raise ValueError('Informe o equipamento negociado.')
 for key in ('equipment', 'counterparty', 'reference'):
  if key in entry and (not isinstance(entry[key], str) or len(entry[key]) > 250):
   raise ValueError('Os dados do equipamento, contraparte e referência aceitam até 250 caracteres.')
 for key in ('amount_cents', 'cost_cents'):
  if key == 'cost_cents' and entry.get(key, '') == '':
   entry.pop(key, None)
   continue
  value = str(entry[key])
  if not value.isascii() or not value.isdecimal() or len(value) > 12:
   raise ValueError('Informe um valor monetário válido.')
  entry[key] = int(value)
 if not entry['amount_cents']:
  raise ValueError('Informe um valor maior que zero.')
 if 'cost_cents' in entry and category != 'equipment_sale':
  raise ValueError('O custo do equipamento vendido só se aplica a vendas de equipamentos.')
 for key in ('due_date', 'settled_date'):
  if entry.get(key):
   try:
    entry[key] = date.fromisoformat(entry[key]).isoformat()
   except (ValueError, TypeError):
    raise ValueError('Informe datas válidas para vencimento e pagamento.') from None
 if entry['status'] == 'Pendente' and entry.get('settled_date'):
  raise ValueError('Informe a data do pagamento apenas para lançamentos pagos.')
 if category and entry['status'] == 'Pago' and not entry.get('settled_date'):
  raise ValueError('Informe a data do pagamento ou recebimento.')


def ledger_entry(entry):
 category = entry.get('category')
 operation_date = date.fromisoformat(entry['date']).isoformat()
 payment_date = (entry.get('settled_date') or operation_date) if entry['status'] == 'Pago' else ''
 label, _, operating = CATEGORIES.get(category, (entry['type'] + ' sem categoria', entry['type'], True))
 return {**entry, 'date': operation_date, 'category_label': label, 'payment_date': payment_date, 'operating': operating}


def totals():
 return dict.fromkeys(('revenue', 'sales', 'direct_costs', 'expenses', 'result', 'missing_cost', 'unpriced_sales',
                       'received', 'paid', 'opening', 'receivable', 'payable', 'overdue_receivable',
                       'overdue_payable', 'equipment_purchases'), 0)


def ledger_summary(entries, start, end, today):
 summary = totals()
 categories = defaultdict(totals)
 companies = defaultdict(totals)
 products = {}
 visible = []

 for raw in entries:
  entry = ledger_entry(raw)
  income = entry['type'] == 'Receita'
  category = entry.get('category', '')
  amount = entry['amount_cents']
  booked = start <= entry['date'] <= end
  paid_date = entry['payment_date']
  settled = bool(paid_date and start <= paid_date <= end)
  due = entry.get('due_date') or entry['date']
  pending = not paid_date and start <= due <= end
  change = totals()
  if paid_date and paid_date < start:
   change['opening'] = amount if income else -amount
  if settled:
   change['received' if income else 'paid'] = amount
  if pending:
   key = 'receivable' if income else 'payable'
   change[key] = amount
   if due < today:
    change['overdue_' + key] = amount
  if booked:
   if category == 'equipment_sale':
    cost = entry.get('cost_cents')
    change['sales'] = amount
    change['missing_cost'] = int(cost is None)
    # Exclude sales without a cost from the calculated result.
    change['unpriced_sales'] = amount if cost is None else 0
    change['direct_costs'] = cost or 0
   if category == 'direct_cost':
    change['direct_costs'] = amount
   if category in ('resale_purchase', 'own_equipment'):
    change['equipment_purchases'] = amount
   if entry['operating']:
    if income:
     change['revenue'] = amount
    elif category != 'direct_cost':
     change['expenses'] = amount
   change['result'] = change['revenue'] - change['direct_costs'] - change['expenses'] - change['unpriced_sales']
   if category in EQUIPMENT_CATEGORIES:
    name = entry['equipment']
    product = products.setdefault(' '.join(name.casefold().split()), {
     'name': name, 'sales': 0, 'purchases': 0, 'costs': 0, 'known_sales': 0, 'missing_cost': 0,
    })
    if category == 'equipment_sale':
     product['sales'] += amount
     product['costs'] += cost or 0
     product['known_sales'] += amount if cost is not None else 0
     product['missing_cost'] += int(cost is None)
    else:
     product['purchases'] += amount
  if booked or settled or pending:
   visible.append({**entry, 'booked': booked, 'settled': settled, 'pending': pending})
  if booked or settled or pending or change['opening']:
   targets = [summary, companies[entry.get('client_id') or None]]
   if booked or settled or pending:
    targets.append(categories[(category, entry['category_label'])])
   for target in targets:
    for key, value in change.items():
     target[key] += value

 return {
  'totals': summary,
  'entries': sorted(visible, key=lambda entry: (entry['date'], entry['id']), reverse=True),
  'categories': [{'id': key, 'label': label, **values} for (key, label), values in categories.items()],
  'companies': [{'client_id': client_id, **values} for client_id, values in companies.items()],
  'products': sorted(products.values(), key=lambda product: (-product['sales'], product['name'].casefold())),
 }
