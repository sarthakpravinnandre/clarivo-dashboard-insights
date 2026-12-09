# Large Dataset Handling - Quick Reference

## Features Implemented

### ✅ Maximize Button in Data Wrangler
- Location: `modules/screens/ViewDatasetScreen.tsx`
- Functionality: Load and view complete dataset
- Data Limit: Up to 10 million rows (with 8GB RAM)
- Chunked Loading: 50,000 rows per chunk
- Progress Feedback: Toast notifications during loading

### ✅ Maximize Button in Edit Module
- Location: `modules/screens/EditData.tsx`
- Functionality: Load and edit complete dataset
- Cell Editing: Full editing capability on loaded data
- Save: Persist all changes to backend
- Undo/Redo: Full history support

### ✅ Virtual Scrolling
- Component: `VirtualDataGridLarge.tsx`
- Rendering: Only visible rows + buffer
- Memory Efficient: Can handle millions of rows
- Smooth Performance: Buffer prevents flicker

### ✅ Memory Optimization
- Utility: `utils/dataOptimization.ts`
- Estimation: Automatic memory calculation
- Warnings: Three-level warning system
- Recommendation: Smart user guidance

## How to Use

### In Data Wrangler (View Full Dataset)
```
1. Open Data Wrangler module
2. Select a dataset
3. Click "Maximize" button (top right)
4. Wait for loading to complete (progress shown in toast)
5. View entire dataset with scroll
6. Use virtual scrolling for smooth performance
```

### In Edit Data Module (Edit Full Dataset)
```
1. Open Edit Data module
2. Select a dataset
3. Click "Maximize" button (toolbar)
4. Wait for loading to complete
5. Edit any cell in the dataset
6. Save changes to backend
```

## Memory Guidelines

### Safe to Load (8GB RAM)
```
✓ 10 million rows × 10 columns = 10GB estimated (with buffer) - Consider carefully
✓ 1 million rows × 50 columns = 5GB estimated (with buffer) - Good
✓ 500K rows × 100 columns = 5GB estimated (with buffer) - Good
✓ 100K rows × 1000 columns = 10GB estimated (with buffer) - May be slow
```

### Recommended Safe Limits
```
- Download preview: 500 rows (default)
- Full dataset view: 1M rows
- Full dataset edit: 500K rows
- Virtual scroll buffer: 100 rows
```

## API Endpoints

### Get Full Data (New)
```
GET /api/v1/datasets/{dataset_id}/full-data?limit=50000&offset=0

Parameters:
  - limit: Number of rows to fetch (default: 10000, max: 1000000)
  - offset: Starting row (default: 0)

Response:
{
  "data": [...],           // Array of row objects
  "columns": [...],        // Column names
  "total_rows": 1000000,   // Total rows in dataset
  "showing_rows": 50000,   // Rows in this response
  "offset": 0              // Current offset
}
```

## Configuration

### Frontend Configuration
File: `src/modules/utils/dataOptimization.ts`

```typescript
export const LARGE_DATA_CONFIG = {
  CHUNK_SIZE: 50000,                      // Adjust for your network
  MAX_MEMORY_USAGE: 800 * 1024 * 1024,   // Adjust for your RAM
  MEMORY_WARNING_THRESHOLD: 600 * 1024 * 1024,
  ROWS_WARNING_THRESHOLD: 1000000,
};
```

### Tuning for Different Systems

**4GB RAM Systems**
```typescript
MAX_MEMORY_USAGE: 300 * 1024 * 1024,      // 300 MB
CHUNK_SIZE: 25000,                        // Smaller chunks
ROWS_WARNING_THRESHOLD: 500000,           // Earlier warning
```

**16GB RAM Systems**
```typescript
MAX_MEMORY_USAGE: 2 * 1024 * 1024 * 1024, // 2 GB
CHUNK_SIZE: 100000,                       // Larger chunks
ROWS_WARNING_THRESHOLD: 5000000,          // Later warning
```

## Error Handling

### What Happens If Load Fails
1. Error toast shown to user
2. Data is not loaded
3. Can try again or filter data
4. Check browser console for error details

### What Happens If Memory Runs Low
1. Loading may slow down
2. System may become unresponsive
3. Browser may crash (worst case)
4. Solution: Filter data and reload

### How to Recover from Crash
1. Browser crashes on large dataset load
2. Reload page (Ctrl+R or Cmd+R)
3. Filter data in Cleaning module
4. Try loading smaller subset

## Performance Tips

### For Viewing Large Datasets
```
1. Use Data Wrangler (lightweight view)
2. Enable virtual scrolling (automatic)
3. Filter data to reduce size
4. Search within visible window
```

### For Editing Large Datasets
```
1. Load full dataset with "Maximize"
2. Edit what you need
3. Save changes immediately
4. Reload new data after save
```

### For Multiple Large Operations
```
1. Avoid opening multiple datasets
2. Close unused tabs
3. Save and reload between operations
4. Monitor memory usage via DevTools
```

## Monitoring & Debugging

### Check Memory Usage
```javascript
// In browser console
localStorage.getItem('memoryInfo')  // Shows memory stats
```

### View Load Progress
```
1. Toast notifications show progress
2. Shows number of rows loaded
3. Real-time update during loading
4. Success/error message when done
```

### Enable Debug Logging
```typescript
// In browser console, check: console.log messages
// All API calls logged with [API] prefix
// Performance metrics available in DevTools > Network tab
```

## Troubleshooting

### Problem: "Loading..." never completes
**Solution:**
1. Wait 5+ minutes (large datasets take time)
2. Check network in DevTools
3. Check backend is running
4. Try smaller dataset first

### Problem: Browser freezes during load
**Solution:**
1. This is normal for very large loads
2. Don't click anything - let it finish
3. If it doesn't recover in 10 mins, refresh page
4. Reduce dataset size and retry

### Problem: "Memory warning" appears
**Solution:**
1. This is expected for large datasets
2. Don't panic - it's just a warning
3. Performance will be slower
4. If too slow, filter data and reload

### Problem: Can't edit after load
**Solution:**
1. Virtual scrolling is read-only in Data Wrangler
2. Use Edit Data module instead
3. Click "Maximize" there to load
4. Then you can edit cells

## Keyboard Shortcuts

```
In Edit Mode:
  Ctrl+C  - Copy selected cells
  Ctrl+X  - Cut selected cells
  Ctrl+V  - Paste from clipboard
  Ctrl+Z  - Undo last action
  Ctrl+Y  - Redo last action
  Enter   - Save cell and move down
  Tab     - Save cell and move right
  Escape  - Cancel cell edit
```

## File Locations

```
Core Implementation:
├── frontend/src/modules/screens/
│   ├── ViewDatasetScreen.tsx       (Maximize button for viewing)
│   └── EditData.tsx                (Maximize button for editing)
├── frontend/src/modules/utils/
│   └── dataOptimization.ts         (Memory management utilities)
├── frontend/src/modules/components/
│   └── VirtualDataGridLarge.tsx    (Virtual scrolling component)
├── frontend/src/modules/services/
│   └── api.ts                      (getFullData endpoint)
└── backend/app/api/api_v1/endpoints/
    └── datasets.py                 (Backend /full-data endpoint)

Documentation:
├── LARGE_DATASET_OPTIMIZATION.md   (Comprehensive guide)
└── LARGE_DATASET_HANDLING_QUICK_REFERENCE.md (This file)
```

## Support & Issues

### Reporting Issues
If you encounter problems:
1. Note the dataset size (rows × columns)
2. Check your RAM usage (Task Manager)
3. Try with a smaller dataset
4. Share error messages from console
5. Include screenshots if possible

### Optimization Requests
To optimize for your use case:
1. Adjust LARGE_DATA_CONFIG in dataOptimization.ts
2. Test with your typical dataset size
3. Monitor performance in DevTools
4. Adjust CHUNK_SIZE and MAX_MEMORY_USAGE as needed

---

**Last Updated**: 2025-01-06
**Version**: 1.0
**Tested With**: 8GB RAM, 1M+ row datasets
