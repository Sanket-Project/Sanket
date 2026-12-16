import asyncio
import json
from collections import defaultdict
from datetime import datetime, timedelta
from pathlib import Path
from uuid import UUID

import httpx
import openpyxl
from sqlalchemy import text

from app.config import get_settings
from app.core.database import Database
from app.models.tenant import Tenant
from app.services.decision_builder import build_decisions, load_policy

ROOT = Path(__file__).parents[1]

async def main():
    credentials = json.loads((ROOT / '_to_delete/tmp/demo-session.json').read_text())
    async with httpx.AsyncClient(base_url='http://127.0.0.1:8010/api/v1', timeout=120) as client:
        login = await client.post('/auth/dev-login', json={
            'tenant_slug': 'swecha-demo', 'email': credentials['email'], 'password': credentials['password']})
        login.raise_for_status()
        client.headers['Authorization'] = 'Bearer ' + login.json()['access_token']
        response = await client.get('/buying-sheet')
        response.raise_for_status()
        sheet = response.json()
    style = next(s for s in sheet['winning'] if s['style_code'] == 'SWF-TOP-008')
    now = datetime.fromisoformat(sheet['generated_at'].replace('Z', '+00:00'))
    db = Database(get_settings())
    try:
        await db.assert_tenant_isolation_enforced(strict=True)
        tenant_id = await db.lookup_tenant('slug', 'swecha-demo')
        params = {'product': UUID(style['product_id']), 'now': now, 'start': now-timedelta(days=30),
                  'week': (now-timedelta(days=now.weekday())).date(), 'run': UUID(sheet['forecast_run_id'])}
        async with db.session(str(tenant_id)) as session:
            sales = dict((await session.execute(text('''
                SELECT h.sku_id, sum(h.units_sold) FROM historical_sales h JOIN skus s ON s.id=h.sku_id
                WHERE s.product_id=:product AND h.sale_time >= :start AND h.sale_time <= :now
                GROUP BY h.sku_id'''), params)).all())
            stock = {r.sku_id: r for r in (await session.execute(text('''
                SELECT i.sku_id, sum(greatest(0,i.on_hand_units-i.reserved_units)) AS available,
                sum(i.inbound_units) AS inbound FROM inventory_levels i JOIN skus s ON s.id=i.sku_id
                WHERE s.product_id=:product GROUP BY i.sku_id'''), params)).all()}
            forecasts = dict((await session.execute(text('''
                WITH weekly AS (SELECT f.sku_id,f.forecast_date,avg(f.p50) AS p50
                  FROM forecast_results f JOIN skus s ON s.id=f.sku_id
                  WHERE s.product_id=:product AND f.run_id=:run AND f.forecast_date>=:week
                  GROUP BY f.sku_id,f.forecast_date),
                ranked AS (SELECT *,row_number() OVER(PARTITION BY sku_id ORDER BY forecast_date) AS n FROM weekly)
                SELECT sku_id,sum(p50) FROM ranked WHERE n<=4 GROUP BY sku_id'''), params)).all())
            tenant = await session.get(Tenant, tenant_id)
            decisions = await build_decisions(session, tenant_id=tenant_id, industry='fashion',
                                               policy=load_policy(tenant.settings), now=now)
        orders = defaultdict(int)
        for d in decisions.decisions:
            if d.kind == 'purchase_order':
                orders[d.sku_id] += d.recommended_units
        workbook = Path.home() / 'Downloads/sanket_buying_sheet_fashion_2026-10-30.xlsx'
        ws = openpyxl.load_workbook(workbook)['Winning']
        title_row = next(i for i, row in enumerate(ws.iter_rows(values_only=True),1)
                         if any(style['name'] in str(v) for v in row if v))
        checks = []
        for ci, colour in enumerate(style['colours']):
            for size, cell in colour['cells'].items():
                ids = [UUID(i) for i in cell['sku_ids']]
                expected = {
                    'sold': sum(float(sales.get(i, 0)) for i in ids),
                    'forecast': sum(float(forecasts[i]) for i in ids) if all(i in forecasts for i in ids) else None,
                    'in_stock': sum(float(stock[i].available) for i in ids),
                    'to_order': sum(orders[str(i)] for i in ids) if all(str(i) in decisions.valid_until for i in ids) else None,
                    'on_order': sum(float(stock[i].inbound) for i in ids),
                }
                for metric, value in expected.items():
                    assert cell[metric] == value or (value is not None and abs(cell[metric]-value)<1e-8), (cell,metric,value)
                col = 3+style['sizes'].index(size)
                for mi, metric in enumerate(('sold','forecast','in_stock','to_order')):
                    actual = ws.cell(title_row+2+ci*4+mi,col).value
                    expected_excel = expected[metric] if expected[metric] is not None else 'No forecast'
                    assert actual == expected_excel or (isinstance(actual,(int,float)) and abs(actual-expected_excel)<1e-8), (metric,actual,expected_excel)
                checks.append({'colour':colour['colour'],'size':size,'sku_codes':cell['sku_codes'],**expected})
        assert style['totals']['sold'] == sum(float(v) for v in sales.values())
        assert style['totals']['in_stock'] == sum(float(v.available) for v in stock.values())
        assert abs(style['totals']['forecast'] - sum(float(v) for v in forecasts.values())) < 1e-8
        result = {'checked_at':now.isoformat(),'style':style['name'],'code':style['style_code'],
                  'rank':style['rank'],'totals':style['totals'],'coverage':sheet['coverage'],
                  'forecast_run_id':sheet['forecast_run_id'],'workbook':str(workbook),
                  'sql_api_decisions_excel_match':True,'cells':checks}
        destination=ROOT/'docs/audit/2026-10-30-daily-buying-sheet/reconciliation.json'
        destination.parent.mkdir(parents=True,exist_ok=True)
        destination.write_text(json.dumps(result,indent=2))
        print(json.dumps({k:v for k,v in result.items() if k!='cells'},indent=2))
    finally:
        await db.close()

asyncio.run(main())
