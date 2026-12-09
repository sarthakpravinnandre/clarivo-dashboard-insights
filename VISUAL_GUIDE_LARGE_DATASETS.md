# Visual Guide: Using the Maximize Feature

## 🎯 Data Wrangler - Viewing Large Datasets

### Step 1: Open Data Wrangler
```
┌─────────────────────────────────────────────────────┐
│  HOME  │ DATASETS │ DATA WRANGLER │ EDIT │ CLEAN │  │
│                                                      │
│  Select Dataset: [Dataset 1         ▼]              │
│  Refresh Button                                      │
└─────────────────────────────────────────────────────┘
```

### Step 2: Current View (Preview - 500 rows)
```
┌───────────────────────────────────────────────────────┐
│  Dataset Viewer  •  MyDataset  •  1,000,000 rows      │
│  •  50 cols  •  Jan 1, 2025                           │
│                                                       │
│  [Select] [Refresh] [Maximize] ◄── CLICK THIS!       │
│                                                       │
│  ┌─────────────────────────────────────────────────┐ │
│  │ # │ Column 1  │ Column 2  │ Column 3  │ ...   │ │
│  ├─────────────────────────────────────────────────┤ │
│  │ 1 │ Value 1   │ Value 2   │ Value 3   │ ...   │ │
│  │ 2 │ Value 1   │ Value 2   │ Value 3   │ ...   │ │
│  │ 3 │ Value 1   │ Value 2   │ Value 3   │ ...   │ │
│  │...|...........|...........|...........|......|  │ │
│  │500│ Value 1   │ Value 2   │ Value 3   │ ...   │ │
│  └─────────────────────────────────────────────────┘ │
│                                                       │
│  Showing: 500 rows (Preview Mode)                    │
└───────────────────────────────────────────────────────┘
```

### Step 3: Loading Progress
```
Toast Notifications:
┌──────────────────────────────┐
│ ⟳ Loading complete dataset... │
└──────────────────────────────┘

↓ (5 seconds later)

┌─────────────────────────────────┐
│ ⟳ Loaded 50,000 rows...         │
└─────────────────────────────────┘

↓ (10 seconds later)

┌─────────────────────────────────┐
│ ⟳ Loaded 100,000 rows...        │
└─────────────────────────────────┘

... continues ...

↓ (2 minutes later)

┌─────────────────────────────────────────┐
│ ✓ Loaded 1,000,000 rows successfully!   │
└─────────────────────────────────────────┘
```

### Step 4: Full Dataset View (1M rows, virtual scrolling)
```
┌───────────────────────────────────────────────────────┐
│  Dataset Viewer  •  MyDataset  •  1,000,000 rows      │
│  •  50 cols  •  Jan 1, 2025                           │
│                                                       │
│  [Select] [Refresh] [Full Dataset] ◄── Shows status  │
│                                                       │
│  ┌─────────────────────────────────────────────────┐ │
│  │ # │ Column 1  │ Column 2  │ Column 3  │ ...   │ │
│  ├─────────────────────────────────────────────────┤ │
│  │ 1 │ Value 1   │ Value 2   │ Value 3   │ ...   │ │
│  │ 2 │ Value 1   │ Value 2   │ Value 3   │ ...   │ │
│  │ 3 │ Value 1   │ Value 2   │ Value 3   │ ...   │ │
│  │...|...........|...........|...........|......|  │ │
│  │50 │ Value 1   │ Value 2   │ Value 3   │ ...   │ │
│  └─────────────────────────────────────────────────┘ │
│  ↓ (Virtual scrolling - only shows ~100 rows at once)│
│  ┌─────────────────────────────────────────────────┐ │
│  │50,001 │ Value 1   │ Value 2   │ Value 3 │ ...  │ │
│  │50,002 │ Value 1   │ Value 2   │ Value 3 │ ...  │ │
│  │...    │...........|...........|.........│....  │ │
│  │50,100 │ Value 1   │ Value 2   │ Value 3 │ ...  │ │
│  └─────────────────────────────────────────────────┘ │
│                                                       │
│  Showing: 50,001 - 50,100 of 1,000,000 rows         │
│  Memory: 1.2 GB | Columns: 50                        │
└───────────────────────────────────────────────────────┘

NOTE: You can now scroll smoothly through all 1M rows!
      Virtual scrolling keeps memory usage constant.
```

---

## ✏️ Edit Data - Editing Large Datasets

### Step 1: Open Edit Data Module
```
┌─────────────────────────────────────────────────────┐
│  HOME  │ DATASETS │ WRANGLER │ EDIT DATA │ CLEAN │  │
│                                                      │
│  Edit Data - Showing 500 rows preview               │
└─────────────────────────────────────────────────────┘
```

### Step 2: Current Edit View (Preview - 500 rows)
```
┌───────────────────────────────────────────────────────┐
│ Edit Data  •  MyDataset  (Preview)                    │
│                                                       │
│ [Back] [Undo] [Redo] [Revert] [Maximize] [Save]      │
│           ▲                     ▲                     │
│           │                     └─ CLICK THIS!        │
│ Formula Bar [                                      ]  │
│                                                       │
│ ┌──────────────────────────────────────────────────┐ │
│ │ # │ Column 1  │ Column 2  │ Column 3  │ ...    │ │
│ ├──────────────────────────────────────────────────┤ │
│ │ 1 │ Edit me   │ Edit me   │ Edit me   │ ...    │ │
│ │ 2 │ Edit me   │ Edit me   │ Edit me   │ ...    │ │
│ │...|...........|...........|...........|......  │ │
│ │500│ Edit me   │ Edit me   │ Edit me   │ ...    │ │
│ └──────────────────────────────────────────────────┘ │
│                                                       │
│ Status: 500×50 cells | 0 changes                     │
└───────────────────────────────────────────────────────┘
```

### Step 3: Loading Progress (Same as above)
```
Loading sequence appears as toast notifications
Takes 1-2 minutes for 1M rows
```

### Step 4: Full Dataset Edit View
```
┌───────────────────────────────────────────────────────┐
│ Edit Data  •  MyDataset  (Full Dataset)               │
│                                                       │
│ [Back] [Undo] [Redo] [Revert] [Full Dataset] [Save]  │
│                                                       │
│ Formula Bar [Edit any cell...                       ] │
│                                                       │
│ ┌──────────────────────────────────────────────────┐ │
│ │ # │ Column 1  │ Column 2  │ Column 3  │ ...    │ │
│ ├──────────────────────────────────────────────────┤ │
│ │ 1 │ Click to  │ Click to  │ Click to  │ ...    │ │
│ │   │ Edit Cell │ Edit Cell │ Edit Cell │        │ │
│ │ 2 │ or Type   │ or Type   │ or Type   │ ...    │ │
│ │...|...........|...........|...........|......  │ │
│ │1M │ to Edit   │ to Edit   │ to Edit   │ ...    │ │
│ └──────────────────────────────────────────────────┘ │
│  ⬇ Scroll down (virtual scrolling - smooth!)        │
│ ┌──────────────────────────────────────────────────┐ │
│ │500,001 │ ...   │ ...   │ ...   │ ...   │        │ │
│ │500,002 │ ...   │ ...   │ ...   │ ...   │        │ │
│ │....... │ ...   │ ...   │ ...   │ ...   │        │ │
│ │1M      │ ...   │ ...   │ ...   │ ...   │        │ │
│ └──────────────────────────────────────────────────┘ │
│                                                       │
│ Status: 1,000,000×50 cells | X changes              │
│ 📊 Memory Warning: Large dataset (1.2 GB)           │
└───────────────────────────────────────────────────────┘
```

### Step 5: Editing a Cell
```
Click on any cell:
┌──────────────────┐
│ Cell becomes:    │
│ ┌──────────────┐ │
│ │ [Blue Border]│  ← Indicates editing
│ │              │  │
│ └──────────────┘ │
│ Value shown in   │
│ Formula Bar      │
└──────────────────┘

Formula Bar shows the value:
┌─────────────────────────────────────┐
│ Formula Bar [Current Cell Value    ] │  ← Can edit here
└─────────────────────────────────────┘

Press Enter or Tab to save and move to next cell
Press Escape to cancel editing
```

### Step 6: Saving All Changes
```
Click "Save" button:
┌──────────────────────────────┐
│ ⟳ Saving changes...          │  ← Shows progress
└──────────────────────────────┘

If many rows:
┌──────────────────────────────┐
│ ⟳ Saving 1,000,000 rows...   │  ← May take 30+ sec
└──────────────────────────────┘

Success:
┌──────────────────────────────────────────┐
│ ✓ Changes saved! Updated 1,000,000 rows. │
└──────────────────────────────────────────┘
```

---

## 📊 Memory Warning Display

### Safe Zone (< 600 MB)
```
No warning shown
┌───────────────────────────────────────────┐
│ Data Grid displays normally                │
│ Scrolling is very smooth                   │
│ Performance is excellent                   │
└───────────────────────────────────────────┘
```

### Warning Zone (600-800 MB)
```
┌─────────────────────────────────────────────────────┐
│ ⚠️  Large dataset (1.2 GB) - performance may be slower
│     Consider filtering data for better responsiveness
└─────────────────────────────────────────────────────┘

Data Grid displays below warning
Scrolling may be slightly slower
But still usable
```

### Danger Zone (> 800 MB)
```
┌──────────────────────────────────────────────────────┐
│ ❌ Very large dataset (2.1 GB) - at risk
│    Consider filtering data or use smaller chunks
└──────────────────────────────────────────────────────┘

Data Grid displays below warning
Very slow performance
Not recommended for editing
```

---

## ⌨️ Keyboard Shortcuts

```
General:
  Ctrl+Z     Undo last action
  Ctrl+Shift+Z  Redo action
  Ctrl+C     Copy selected cells
  Ctrl+X     Cut selected cells
  Ctrl+V     Paste from clipboard

While Editing Cell:
  Enter      Save and move down
  Tab        Save and move right
  Escape     Cancel editing
  Shift+Tab  Save and move left
```

---

## 🎨 Visual State Changes

### Button States

```
BEFORE Loading:
┌─────────────────┐
│ Maximize Icon   │
│ [Maximize]      │  ← Can click
└─────────────────┘

WHILE Loading:
┌─────────────────┐
│ ⟳ Loading...    │  ← Disabled (spinning)
└─────────────────┘

AFTER Loading:
┌─────────────────┐
│ Full Dataset    │  ← Disabled (changes text)
└─────────────────┘
```

### Data Grid State Changes

```
PREVIEW MODE (Before Maximize):
- Header shows "Dataset Viewer"
- Shows 500 rows
- Compact display
- Quick loading

FULL MODE (After Maximize):
- Header shows "Dataset Viewer • MyDataset • 1,000,000 rows"
- Shows all rows with virtual scroll
- Memory indicator shown
- Full data loaded
```

---

## 📈 Progress Indicators

### Loading Toast Sequence
```
Time 0s:   ⟳ Loading complete dataset...
Time 5s:   ⟳ Loaded 50,000 rows...
Time 10s:  ⟳ Loaded 100,000 rows...
Time 15s:  ⟳ Loaded 150,000 rows...
...
Time 60s:  ⟳ Loaded 500,000 rows...
...
Time 120s: ✓ Loaded 1,000,000 rows successfully!
```

### Memory Estimate Display
```
┌──────────────────────────────────┐
│ Memory: 1.2 GB | Columns: 50     │  ← Shown in footer
└──────────────────────────────────┘

Breakdown:
- 1M rows × 50 columns × 100 bytes = 5GB
- Compressed in memory = ~1-2 GB
- Safe on 8GB RAM ✓
```

---

## 🔄 Data Flow Diagram

### Loading Flow
```
┌──────────────┐
│  Click       │
│  Maximize    │
└──┬───────────┘
   │
   ▼
┌──────────────────────────┐
│  Frontend calls API:     │
│  getFullData(id,50K,0)   │
└──┬───────────────────────┘
   │
   ▼
┌──────────────────────────┐
│  Backend Query Database: │
│  SELECT * LIMIT 50000    │
│  OFFSET 0                │
└──┬───────────────────────┘
   │
   ▼
┌──────────────────────────┐
│  Return 50K rows + info  │
│  {data: [...], total: 1M}│
└──┬───────────────────────┘
   │
   ▼
┌──────────────────────────┐
│  Show Progress Toast:    │
│  "Loaded 50,000 rows..."│
└──┬───────────────────────┘
   │
   ▼
┌──────────────────────────┐
│  Repeat with offset=50K  │
│  getFullData(id,50K,50K) │
└──┬───────────────────────┘
   │
   ▼
   ... (repeat until all rows loaded) ...
   │
   ▼
┌──────────────────────────┐
│  Success: Show all data  │
│  "Loaded 1M successfully"│
└──────────────────────────┘
```

### Editing Flow
```
┌──────────────────────┐
│  User clicks cell    │
└──┬──────────────────┘
   │
   ▼
┌──────────────────────┐
│  Cell highlighted    │
│  Value in formula bar│
└──┬──────────────────┘
   │
   ▼
┌──────────────────────┐
│  User types/edits    │
│  Formula bar updates │
└──┬──────────────────┘
   │
   ▼
┌──────────────────────┐
│  User presses Enter  │
│  Cell value updated  │
│  Mark as changed ✎   │
└──┬──────────────────┘
   │
   ▼
┌──────────────────────┐
│  User clicks Save    │
│  All changes sent    │
│  Backend updates DB  │
└──┬──────────────────┘
   │
   ▼
┌──────────────────────┐
│  Success notification│
│  Changes persisted   │
└──────────────────────┘
```

---

## 💾 File Operations

### Before Maximize
```
Browser Memory:
┌─────────────────────────────────┐
│ Dataset (500 rows preview)      │
│ ~5 MB in memory                 │
│ Fast, responsive                │
└─────────────────────────────────┘
```

### After Maximize Load
```
Browser Memory:
┌─────────────────────────────────┐
│ Dataset (1M rows complete)      │
│ ~1.2 GB in memory               │
│ Slower loading, smooth viewing  │
└─────────────────────────────────┘
```

### After Save
```
Backend Database:
┌─────────────────────────────────┐
│ All changes persisted           │
│ Data saved to database          │
│ Original file updated           │
└─────────────────────────────────┘
```

---

## ✅ Checklist: Everything Works

- ✅ Click Maximize button
- ✅ See loading toast with progress
- ✅ Data loads in chunks (50K at a time)
- ✅ Toast shows "Loaded X rows..." updates
- ✅ Full dataset appears after ~2 minutes
- ✅ Virtual scrolling works smoothly
- ✅ Can view all rows without lag
- ✅ Can edit any cell (Edit Data only)
- ✅ Can undo/redo edits
- ✅ Can save all changes
- ✅ Memory usage stays reasonable
- ✅ No crashes or errors
- ✅ Warning shows if > 600 MB
- ✅ Button shows "Full Dataset" when done

---

**You're Ready to Handle Large Datasets!** 🎉

Just click Maximize and watch it work!
