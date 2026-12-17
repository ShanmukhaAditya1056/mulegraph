import os
import random
import uuid
from datetime import datetime, timedelta
from faker import Faker
import pg8000.native
from neo4j import GraphDatabase
from dotenv import load_dotenv

import sys

# Load environment variables
env_path = os.path.abspath(os.path.join(os.path.dirname(__file__), '../api/.env'))
load_dotenv(dotenv_path=env_path)

# Database Credentials
PG_HOST = os.getenv('PG_HOST', 'localhost')
PG_PORT = os.getenv('PG_PORT', '5432')
PG_USER = os.getenv('PG_USER', 'postgres')
PG_PASS = os.getenv('PG_PASSWORD')
PG_NAME = os.getenv('PG_DATABASE', 'mulegraph')
if not PG_PASS:
    sys.exit('PG_PASSWORD is not set. Add it to api/.env.')

NEO4J_URI = os.getenv('NEO4J_URI', 'bolt://localhost:7687')
NEO4J_USER = os.getenv('NEO4J_USER', 'neo4j')
NEO4J_PASS = os.getenv('NEO4J_PASSWORD', 'password')

fake = Faker('en_IN')

def generate_accounts(num_accounts):
    accounts = []
    for _ in range(num_accounts):
        accounts.append({
            'account_id': str(uuid.uuid4())[:8],
            'name': fake.name(),
            'upi_id': f"{fake.user_name()}@{fake.random_element(['okicici', 'okaxis', 'okhdfcbank', 'oksbi', 'paytm'])}",
            'is_mule': False,
            'role': 'legitimate'
        })
    return accounts

def generate_transactions(accounts, num_normal_txns):
    transactions = []
    
    # 1. Normal Transactions (Legitimate)
    for _ in range(num_normal_txns):
        sender = random.choice(accounts)
        receiver = random.choice([a for a in accounts if a['account_id'] != sender['account_id']])
        amount = round(random.uniform(50.0, 10000.0), 2)
        transactions.append({
            'transaction_id': f"TXN{fake.unique.random_number(digits=10)}",
            'sender_id': sender['account_id'],
            'receiver_id': receiver['account_id'],
            'amount': amount,
            'timestamp': fake.date_time_between(start_date='-30d', end_date='now'),
            'upi_id': sender['upi_id']
        })
        
    return transactions

def inject_task_scam(accounts, transactions, num_victims=5, layers=3):
    """
    Task Scam: Multiple victims send to one collection account, which then rapidly fans out to layering accounts.
    """
    victims = random.sample(accounts, num_victims)
    collection = random.choice([a for a in accounts if a not in victims])
    collection['is_mule'] = True
    collection['role'] = 'collection'
    
    layering_nodes = random.sample([a for a in accounts if a not in victims and a != collection], layers)
    for l in layering_nodes:
        l['is_mule'] = True
        l['role'] = 'layering'
        
    base_time = fake.date_time_between(start_date='-5d', end_date='now')
    
    # Victims to Collection (Fan-in)
    total_scam_amount = 0
    for v in victims:
        amt = round(random.uniform(5000.0, 20000.0), 2)
        total_scam_amount += amt
        transactions.append({
            'transaction_id': f"TXN{fake.unique.random_number(digits=10)}",
            'sender_id': v['account_id'],
            'receiver_id': collection['account_id'],
            'amount': amt,
            'timestamp': base_time - timedelta(minutes=random.randint(1, 60)),
            'upi_id': v['upi_id']
        })
        
    # Collection to Layering (Fan-out)
    split_amt = round(total_scam_amount / layers, 2)
    for l in layering_nodes:
        transactions.append({
            'transaction_id': f"TXN{fake.unique.random_number(digits=10)}",
            'sender_id': collection['account_id'],
            'receiver_id': l['account_id'],
            'amount': split_amt,
            'timestamp': base_time + timedelta(minutes=random.randint(1, 15)), # Rapid movement
            'upi_id': collection['upi_id']
        })

def inject_investment_scam(accounts, transactions, num_victims=15):
    """
    Investment Scam: Large number of victims send varying amounts to a supposedly 'legitimate' high-value collection node.
    It then funnels into an offshore/cash-out node over several days.
    """
    victims = random.sample(accounts, num_victims)
    collection = random.choice([a for a in accounts if a not in victims])
    collection['is_mule'] = True
    collection['role'] = 'investment_collection'
    
    cash_out = random.choice([a for a in accounts if a not in victims and a != collection])
    cash_out['is_mule'] = True
    cash_out['role'] = 'cash_out'
    
    base_time = fake.date_time_between(start_date='-15d', end_date='-2d')
    
    total_collected = 0
    for v in victims:
        amt = round(random.uniform(20000.0, 150000.0), 2)
        total_collected += amt
        transactions.append({
            'transaction_id': f"TXN{fake.unique.random_number(digits=10)}",
            'sender_id': v['account_id'],
            'receiver_id': collection['account_id'],
            'amount': amt,
            'timestamp': base_time + timedelta(hours=random.randint(1, 72)),
            'upi_id': v['upi_id']
        })
        
    # Cash-out in chunks
    chunks = random.randint(2, 5)
    chunk_amt = round(total_collected / chunks, 2)
    for i in range(chunks):
        transactions.append({
            'transaction_id': f"TXN{fake.unique.random_number(digits=10)}",
            'sender_id': collection['account_id'],
            'receiver_id': cash_out['account_id'],
            'amount': chunk_amt,
            'timestamp': base_time + timedelta(hours=72 + (i * 12)),
            'upi_id': collection['upi_id']
        })

def load_postgres(transactions):
    print("Connecting to PostgreSQL...")
    conn = pg8000.native.Connection(
        host=PG_HOST, port=int(PG_PORT), user=PG_USER, password=PG_PASS, database=PG_NAME
    )
    
    print(f"Inserting {len(transactions)} transactions into PostgreSQL...")
    insert_query = """
        INSERT INTO transactions (transaction_id, sender_id, receiver_id, amount, timestamp, upi_id)
        VALUES (:tx, :s, :r, :a, :t, :u)
        ON CONFLICT (transaction_id) DO NOTHING
    """
    for txn in transactions:
        conn.run(insert_query, 
            tx=txn['transaction_id'], s=txn['sender_id'], r=txn['receiver_id'], 
            a=txn['amount'], t=txn['timestamp'], u=txn['upi_id']
        )
    
    conn.close()
    print("PostgreSQL load complete.")

def load_neo4j(accounts, transactions):
    print("Connecting to Neo4j...")
    driver = GraphDatabase.driver(NEO4J_URI, auth=(NEO4J_USER, NEO4J_PASS))
    
    with driver.session() as session:
        print(f"Inserting {len(accounts)} accounts into Neo4j...")
        try:
            session.run("CREATE CONSTRAINT account_id IF NOT EXISTS FOR (a:Account) REQUIRE a.id IS UNIQUE")
        except Exception as e:
            pass

        for acc in accounts:
            session.run(
                """
                MERGE (a:Account {id: $account_id})
                SET a.name = $name, a.upi_id = $upi_id, a.is_mule = $is_mule, a.role = $role
                """,
                account_id=acc['account_id'], name=acc['name'], 
                upi_id=acc['upi_id'], is_mule=acc['is_mule'], role=acc['role']
            )
        
        print(f"Inserting {len(transactions)} relationships into Neo4j...")
        for txn in transactions:
            session.run(
                """
                MATCH (sender:Account {id: $sender_id})
                MATCH (receiver:Account {id: $receiver_id})
                MERGE (sender)-[r:TRANSFERRED_TO {tx_id: $tx_id}]->(receiver)
                SET r.amount = $amount, r.timestamp = $timestamp
                """,
                sender_id=txn['sender_id'], receiver_id=txn['receiver_id'],
                tx_id=txn['transaction_id'], amount=txn['amount'], 
                timestamp=txn['timestamp'].isoformat()
            )
            
    driver.close()
    print("Neo4j load complete.")

if __name__ == "__main__":
    NUM_ACCOUNTS = 100
    NUM_TXNS = 800
    
    print("Generating synthetic data...")
    accs = generate_accounts(NUM_ACCOUNTS)
    txns = generate_transactions(accs, NUM_TXNS)
    
    # Inject Scam Topologies
    print("Injecting Task Scam Topology 1...")
    inject_task_scam(accs, txns, num_victims=8, layers=4)
    print("Injecting Task Scam Topology 2...")
    inject_task_scam(accs, txns, num_victims=5, layers=2)
    
    print("Injecting Investment Scam Topology...")
    inject_investment_scam(accs, txns, num_victims=12)
    
    print("Loading databases...")
    load_postgres(txns)
    load_neo4j(accs, txns)
    print("Done! Data is ready for ML and Graph Analysis.")

