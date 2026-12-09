#!/usr/bin/env python3
"""
Verify that the Clarivo backend setup is working correctly
"""
import asyncio
import sys
from pathlib import Path

# Add the app directory to the path
sys.path.append(str(Path(__file__).parent))

from app.services.dataset_service import dataset_service
from app.services.sqlite_service import sqlite_service
from app.services.migration_service import migration_service
from app.services.lightweight_ai_service import lightweight_ai_processor


async def verify_setup():
    """Verify that all services are working correctly"""
    print("🚀 Verifying Clarivo Backend Setup...")
    
    results = {
        'sqlite_service': False,
        'migration_service': False,
        'dataset_service': False,
        'ai_service': False
    }
    
    # Test SQLite Service
    try:
        print("\n📊 Testing SQLite Service...")
        await sqlite_service.initialize()
        datasets = await sqlite_service.list_datasets()
        print(f"✅ SQLite service working - {len(datasets)} datasets found")
        results['sqlite_service'] = True
    except Exception as e:
        print(f"❌ SQLite service failed: {e}")
    
    # Test Migration Service
    try:
        print("\n🔄 Testing Migration Service...")
        migration_status = await migration_service.check_migration_needed()
        print(f"✅ Migration service working - Status: {migration_status.get('recommendation', 'Unknown')}")
        results['migration_service'] = True
    except Exception as e:
        print(f"❌ Migration service failed: {e}")
    
    # Test Dataset Service
    try:
        print("\n📁 Testing Dataset Service...")
        await dataset_service._ensure_initialized()
        datasets = await dataset_service.get_all_datasets()
        print(f"✅ Dataset service working - {len(datasets)} datasets available")
        results['dataset_service'] = True
    except Exception as e:
        print(f"❌ Dataset service failed: {e}")
    
    # Test AI Service
    try:
        print("\n🤖 Testing AI Service...")
        import pandas as pd
        test_df = pd.DataFrame({
            'A': [1, 2, 3, 4, 5],
            'B': [2, 4, 6, 8, 10],
            'C': ['X', 'Y', 'X', 'Y', 'X']
        })
        
        insights = await lightweight_ai_processor.generate_insights(test_df)
        print(f"✅ AI service working - Generated {len(insights)} insights")
        results['ai_service'] = True
    except Exception as e:
        print(f"❌ AI service failed: {e}")
    
    # Summary
    print("\n📋 Setup Verification Summary:")
    print("=" * 40)
    
    all_working = True
    for service, status in results.items():
        status_icon = "✅" if status else "❌"
        print(f"{status_icon} {service.replace('_', ' ').title()}: {'Working' if status else 'Failed'}")
        if not status:
            all_working = False
    
    print("=" * 40)
    
    if all_working:
        print("🎉 All services are working correctly!")
        print("\n🚀 Ready to start the Clarivo backend server.")
        print("\nTo start the server, run:")
        print("   python main.py")
        print("\nOr use the batch file:")
        print("   start-backend.bat")
    else:
        print("⚠️  Some services are not working correctly.")
        print("\nPlease check the error messages above and ensure:")
        print("1. All dependencies are installed (pip install -r requirements.txt)")
        print("2. The data directory exists and is writable")
        print("3. No other processes are using the database files")
    
    return all_working


if __name__ == "__main__":
    success = asyncio.run(verify_setup())
    sys.exit(0 if success else 1)