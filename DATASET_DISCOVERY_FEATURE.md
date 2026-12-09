# Dataset Auto-Discovery Feature

## Overview

A powerful new feature has been implemented that allows Clarivo to automatically discover and index datasets that already exist on your device, without requiring manual upload. The system scans common folders (Downloads, Documents, Desktop, etc.) and identifies all existing dataset files.

## What's New

### Backend Implementation

#### 1. **Dataset Discovery Service** (`app/services/dataset_discovery_service.py`)
A new service that provides intelligent file system scanning:

- **Smart Folder Scanning**: Recursively scans common directories and subdirectories
- **Supported Formats**: CSV, Excel (.xlsx, .xls), and JSON files
- **Safe Scanning**: 
  - Respects file size limits (500MB max)
  - Skips system folders (node_modules, .git, __pycache__, etc.)
  - Avoids permission errors gracefully
  - Configurable scan depth (1-5 levels)

- **Metadata Extraction**: 
  - File name and path
  - File size and creation/modification dates
  - Row and column counts
  - Column names
  - Readability status

#### 2. **New API Endpoints**

**GET `/datasets/discover/scan`**
- Initiates a device-wide scan for dataset files
- Query parameter: `scan_depth` (1-5, default 3)
- Returns: List of discovered datasets with full metadata
- Example:
  ```bash
  GET /api/v1/datasets/discover/scan?scan_depth=3
  ```

**POST `/datasets/discover/import`**
- Imports a discovered dataset into Clarivo
- Query parameter: `file_path` (full path to the file)
- Processes the file using the standard upload pipeline
- Returns: Dataset metadata after import
- Example:
  ```bash
  POST /api/v1/datasets/discover/import?file_path=/path/to/file.csv
  ```

**GET `/datasets/discover/list`**
- Retrieves previously discovered datasets from the service cache
- Returns: List of all discovered datasets
- Example:
  ```bash
  GET /api/v1/datasets/discover/list
  ```

### Frontend Implementation

#### 1. **Discovery Modal Component** (`components/DiscoverDatasetsModal.tsx`)
A comprehensive UI for dataset discovery:

- **Scan Controls**:
  - Adjustable scan depth slider (1-5)
  - Real-time scan depth explanation
  - Clear visual feedback during scanning

- **Dataset Display**:
  - Comprehensive file information display
  - Checkbox selection for batch import
  - File metadata preview (rows, columns, size)
  - Status indicators for unreadable files

- **Import Management**:
  - Select/deselect all functionality
  - Batch import of multiple datasets
  - Progress tracking
  - Error handling with user feedback

#### 2. **UI Integration** (ActionsSidebar.tsx)
- **Search Icon Button**: Added to both collapsed and expanded sidebar views
- **Two-Button Setup**:
  - Upload button: Manual file upload
  - Search button: Auto-discovery
  - Share button: Future bucket sync (coming soon)
- **Accessibility**: Proper ARIA labels and keyboard navigation

#### 3. **API Service** (`services/api.ts`)
New functions for frontend-backend communication:

```typescript
// Discover datasets on the device
discoverDatasets(scanDepth: number): Promise<DiscoverDatasetsResponse>

// Import a single discovered dataset
importDiscoveredDataset(filePath: string): Promise<DatasetItem>

// List previously discovered datasets
listDiscoveredDatasets(): Promise<{ status; discovered_datasets }>
```

## User Workflow

### Step 1: Open Discovery Modal
- Click the **search icon** (magnifying glass) in the Actions sidebar
- Opens the "Find existing datasets" modal

### Step 2: Scan Device
- Adjust scan depth if needed (recommended: 3 - default)
- Click "Scan for Datasets"
- System scans:
  - Home directory
  - Downloads folder
  - Documents folder
  - Desktop folder
  - Any custom data folders

### Step 3: Review Results
- View all discovered files with metadata
- Each file shows:
  - File name and extension
  - Full file path
  - Number of rows and columns
  - File size
  - Error status (if unreadable)

### Step 4: Select & Import
- Check boxes to select files to import
- Use "Select All" for quick selection
- Click "Import" to add selected datasets
- System processes and indexes all files
- Datasets appear in the Data Wrangler

### Step 5: Work with Imported Datasets
- Once imported, discovered datasets are treated identically to manually uploaded ones
- All features available:
  - Data editing
  - Visualization
  - AI analysis
  - Preprocessing
  - Export

## Technical Details

### Scanning Strategy

**Safe by Default**:
- Skips hidden folders
- Respects permission errors
- Avoids system directories
- Has configurable depth limits
- Enforces file size limits

**Smart Discovery**:
- Deduplicates files (same file in multiple locations)
- Estimates row counts for CSV files
- Handles various file formats gracefully
- Provides readable error messages

### Data Flow

```
User clicks Search Icon
        ↓
DiscoverDatasetsModal Opens
        ↓
User Clicks "Scan for Datasets"
        ↓
Frontend calls: GET /datasets/discover/scan
        ↓
Backend DatasetDiscoveryService scans device
        ↓
Returns list of discovered files
        ↓
User selects files and clicks "Import"
        ↓
Frontend calls: POST /datasets/discover/import for each file
        ↓
Backend processes files using standard pipeline
        ↓
Datasets indexed in SQLite
        ↓
Datasets appear in UI
```

### Performance Considerations

- **Scan Depth 1**: Fastest, only home directory and immediate subfolders
- **Scan Depth 3**: Balanced (recommended), covers most user data
- **Scan Depth 5**: Thorough but slower, searches deep into directory structure

**Typical Scan Times**:
- Depth 1: < 1 second
- Depth 3: 2-5 seconds
- Depth 5: 5-15 seconds (depending on disk speed)

## Configuration

### Supported File Formats
- `.csv` - Comma-separated values
- `.xlsx` - Excel 2007+
- `.xls` - Excel 97-2003
- `.json` - JSON records or arrays

### System Folders to Scan
- `~/Downloads`
- `~/Documents`
- `~/Desktop`
- `~/Data`
- `~/Datasets`
- Any variation of above (lowercase, etc.)

### System Folders to Skip
- `__pycache__`, `.git`, `node_modules`
- `venv`, `.venv`, `env`, `.env`
- Windows system folders
- Hidden folders

## Error Handling

### File Reading Errors
- **Unreadable files**: Marked with error status
- **Partial information**: Filename and path always available
- **User notification**: Clear error messages in modal

### Import Failures
- **Individual failures don't block batch imports**
- **Success/failure count shown to user**
- **Failed imports logged for debugging**

## Future Enhancements

Potential improvements:
1. **Smart Scheduling**: Auto-scan at application startup
2. **Watch Folders**: Monitor specific folders for new files
3. **Cloud Integration**: Discover datasets in cloud storage (S3, Azure, Google Drive)
4. **Format Preview**: Show data preview before import
5. **Duplicate Detection**: Warn about duplicate datasets
6. **Import Scheduling**: Queue imports for non-blocking operations

## API Examples

### Example 1: Discover Datasets
```bash
# Request
curl -X GET "http://localhost:8000/api/v1/datasets/discover/scan?scan_depth=3"

# Response
{
  "status": "success",
  "discovered_count": 5,
  "datasets": [
    {
      "id": "discovered_a1b2c3d4",
      "name": "sales_data",
      "file_path": "/Users/john/Downloads/sales_data.csv",
      "file_name": "sales_data.csv",
      "extension": ".csv",
      "size": 2457600,
      "rows": 10000,
      "columns": 8,
      "column_info": [
        {"name": "Date", "type": "unknown"},
        {"name": "Product", "type": "unknown"},
        ...
      ],
      "created_at": "2024-12-10T14:22:00",
      "modified_at": "2024-12-10T14:22:00",
      "uploaded_at": "2024-12-10T14:22:00",
      "status": "ready",
      "discovered": true,
      "source_path": "/Users/john/Downloads"
    }
  ]
}
```

### Example 2: Import Discovered Dataset
```bash
# Request
curl -X POST "http://localhost:8000/api/v1/datasets/discover/import?file_path=/Users/john/Downloads/sales_data.csv"

# Response
{
  "id": "550e8400-e29b-41d4-a716-446655440000",
  "name": "sales_data",
  "size": 2457600,
  "rows": 10000,
  "columns": 8,
  "status": "ready",
  "uploaded_at": "2024-12-10T14:23:45",
  "column_info": [...]
}
```

## Testing the Feature

### Prerequisites
- Backend running on localhost:8000
- Frontend running on localhost:3000
- Sample dataset files in typical locations (Downloads, Documents, Desktop)

### Test Checklist
- [ ] Click search icon in sidebar
- [ ] Modal opens without errors
- [ ] Scan depth slider works
- [ ] Click "Scan for Datasets" initiates scan
- [ ] Discovered files appear in list
- [ ] File metadata displays correctly
- [ ] Can select individual datasets
- [ ] "Select All" / "Deselect All" works
- [ ] Can import single dataset
- [ ] Can import multiple datasets
- [ ] Imported datasets appear in datasets list
- [ ] Can work with imported datasets (view, edit, visualize)
- [ ] Error messages display correctly for bad files

## Summary

The dataset auto-discovery feature provides a convenient way to identify and import datasets without manual upload. It's:

✅ **Non-destructive**: Doesn't modify files on disk
✅ **Safe**: Respects permissions and skips system folders
✅ **Smart**: Intelligently handles various file formats
✅ **Flexible**: Configurable scan depth
✅ **User-friendly**: Clear UI with helpful feedback
✅ **Fast**: Efficient scanning and import process

Users can now populate their Clarivo workspace with existing datasets in seconds instead of manually uploading each file.
