package mimic

// The keyboards of the machines added with mimic's later ones: the ZX Spectrum, the MSX, the BBC Micro, the
// TRS-80, the TI-99/4A and the MEGA65 - the key codes of mimic's machines (their keyboard.rs), the characters
// of the keys and the time the machine's ROM needs to take a key in.

// matrixKeys: the keys of the characters in rows, a key's code made of its row and column by code (a space in
// a row: no key there)
func matrixKeys(rows []string, code func(row, col int) int) map[rune]cpcKey {
	keys := map[rune]cpcKey{}
	for row, cols := range rows {
		for col, c := range []rune(cols) {
			if c != ' ' {
				keys[c] = cpcKey{code(row, col), false}
			}
		}
	}
	return keys
}

// withShifted: the characters of the keys with SHIFT (pairs: the character, the key's own)
func withShifted(keys map[rune]cpcKey, pairs string) map[rune]cpcKey {
	r := []rune(pairs)
	for i := 0; i+1 < len(r); i += 2 {
		keys[r[i]] = cpcKey{keys[r[i+1]].key, true}
	}
	return keys
}

// altOf: the characters of the second shift key by the characters of their keys
func altOf(keys map[rune]cpcKey, of map[rune]rune) map[rune]int {
	alt := map[rune]int{}
	for sym, c := range of {
		alt[sym] = keys[c].key
	}
	return alt
}

// spectrumKeyboard: the ZX Spectrum's keys - row*5+column of its matrix (mimic:
// crates/machine-spectrum/src/keyboard.rs); in K mode a letter is the keyword of its key (J: LOAD), SYMBOL
// SHIFT (36) gives the symbols
func spectrumKeyboard() *keyboard {
	keys := matrixKeys([]string{" ZXCV", "ASDFG", "QWERT", "12345", "09876", "POIUY", " LKJH", "  MNB"}, func(row, col int) int { return row*5 + col })
	keys[' '], keys['\r'], keys['\n'] = cpcKey{35, false}, cpcKey{30, false}, cpcKey{30, false}
	alt := altOf(keys, map[rune]rune{'"': 'P', ',': 'N', '.': 'M', ';': 'O', ':': 'Z', '+': 'K', '-': 'J', '=': 'L', '*': 'B', '/': 'V',
		'<': 'R', '>': 'T', '(': '8', ')': '9', '$': '4', '?': 'C', '!': '1', '@': '2', '#': '3', '%': '5', '&': '6', '\'': '7', '_': '0', '^': 'H'})
	// 3.5 MHz, 50 fields a second: the ROM takes a key held over a few of its scans
	return &keyboard{keys: keys, shift: 0, ret: 30, hold: 280_000, gap: 420_000, lead: 70_000, alt: alt, altKey: 36}
}

// msxKeyboard: the MSX's keys - row*8+bit of its matrix, the international layout (mimic:
// crates/machine-msx/src/lib.rs); CAPS is off at power-up: a capital takes SHIFT
func msxKeyboard() *keyboard {
	keys := matrixKeys([]string{"01234567", "89-=\\[];", "'`,./ AB", "CDEFGHIJ", "KLMNOPQR", "STUVWXYZ"}, func(row, col int) int { return row*8 + col })
	keys[' '], keys['\r'], keys['\n'] = cpcKey{8 * 8, false}, cpcKey{7*8 + 7, false}, cpcKey{7*8 + 7, false}
	withShifted(keys, "!1@2#3$4%5^6&7*8(9)0_-+=|\\{[}]:;\"'~`<,>.?/")
	// 3.58 MHz: the BIOS scans the keyboard every interrupt and takes a key after its debounce
	return &keyboard{keys: keys, shift: 6 * 8, ret: 7*8 + 7, hold: 180_000, gap: 180_000, lead: 60_000, afterReturn: 400_000, letters: "upper-shift"}
}

// bbcKeyboard: the BBC Micro's keys - row*16+column, the MOS's internal key numbers (mimic:
// crates/machine-bbc/src/keyboard.rs); CAPS LOCK is on at power-up: a small letter takes SHIFT
func bbcKeyboard() *keyboard {
	keys := matrixKeys([]string{"", "Q345 8 -^", " WET7I90_", "12DR6UOP[", " AXFYJK@:", " SCGHNL;]", " Z VBM,./", "        \\"}, func(row, col int) int { return row*16 + col })
	keys[' '], keys['\r'], keys['\n'] = cpcKey{0x62, false}, cpcKey{0x49, false}, cpcKey{0x49, false}
	withShifted(keys, "!1\"2#3$4%5&6'7(8)9=-~^|\\{[}]+;*:<,>.?/")
	// 2 MHz: the MOS scans the keyboard 100 times a second
	return &keyboard{keys: keys, shift: 0x00, ret: 0x49, hold: 120_000, gap: 120_000, lead: 40_000, afterReturn: 200_000, letters: "lower-shift"}
}

// trs80Keyboard: the TRS-80's keys - row*8+bit of its matrix (mimic: crates/machine-trs80/src/keyboard.rs);
// capitals only
func trs80Keyboard() *keyboard {
	keys := matrixKeys([]string{"@ABCDEFG", "HIJKLMNO", "PQRSTUVW", "XYZ", "01234567", "89:;,-./"}, func(row, col int) int { return row*8 + col })
	keys[' '], keys['\r'], keys['\n'] = cpcKey{6*8 + 7, false}, cpcKey{6 * 8, false}, cpcKey{6 * 8, false}
	withShifted(keys, "!1\"2#3$4%5&6'7(8)9*:+;<,=->.?/")
	// 1.77 MHz: the ROM's keyboard routine debounces a key
	return &keyboard{keys: keys, shift: 7 * 8, ret: 6 * 8, hold: 110_000, gap: 110_000, lead: 30_000, afterReturn: 250_000}
}

// tiKeyboardOf: the TI-99/4A's keys - column*8+row of its matrix (mimic: crates/machine-ti99/src/keyboard.rs);
// ALPHA LOCK is down at power-up: capitals; FCTN (4) gives " ' ? and the brackets
func tiKeyboardOf() *keyboard {
	keys := matrixKeys([]string{"=", ".LO92SWX", ",KI83DEC", "MJU74FRV", "NHY65GTB", "/;P01AQZ"}, func(col, row int) int { return col*8 + row })
	keys[' '], keys['\r'], keys['\n'] = cpcKey{1, false}, cpcKey{2, false}, cpcKey{2, false}
	withShifted(keys, "!1@2#3$4%5^6&7*8(9)0+=-/:;<,>.")
	alt := altOf(keys, map[rune]rune{'"': 'P', '\'': 'O', '?': 'I', '_': 'U', '[': 'R', ']': 'T', '{': 'F', '}': 'G', '|': 'A', '\\': 'Z', '`': 'C', '~': 'W'})
	// 3 MHz: the console's key scan debounces a key; TI BASIC takes its time for a line
	return &keyboard{keys: keys, shift: 5, ret: 2, hold: 250_000, gap: 250_000, lead: 60_000, afterReturn: 900_000, alt: alt, altKey: 4}
}

// mega65Keyboard: the MEGA65's keys - column*8+row of the C65 matrix (mimic:
// crates/machine-mega65/src/keyboard.rs)
func mega65Keyboard() *keyboard {
	keys := matrixKeys([]string{"", "3WA4ZSE", "5RD6CFTX", "7YG8BHUV", "9IJ0MKON", "+PL-.:@,", " *;  = /", "1  2  Q"}, func(col, row int) int { return col*8 + row })
	keys[' '], keys['\r'], keys['\n'] = cpcKey{7*8 + 4, false}, cpcKey{1, false}, cpcKey{1, false}
	withShifted(keys, "!1\"2#3$4%5&6'7(8)9<,>.?/[:];")
	// 40.5 MHz: the KERNAL scans the keyboard 50 times a second
	return &keyboard{keys: keys, shift: 1*8 + 7, ret: 1, hold: 2_400_000, gap: 2_400_000, lead: 800_000, afterReturn: 2_400_000}
}

// trs80Break: the BREAK key of the TRS-80
const trs80Break = 6*8 + 2

// listingMachine: the machines a BASIC listing is typed into
func listingMachine(m string) bool {
	switch m {
	case "atari8", "apple2", "msx", "bbc", "trs80", "ti99":
		return true
	}
	return false
}

// bootText: what is typed once the machine is up, before BASIC takes a line, and the frames that takes - the
// TRS-80's MEMORY SIZE? (and the Model III's Cass? before it) get ENTER, the date prompt of the MSX's Disk BASIC too
func bootText(machine, model string) (string, int) {
	if machine == "trs80" {
		if model == "3" {
			return "\r\r", 150
		}
		return "\r", 100
	}
	if machine == "msx" { // with a disk ROM, Disk BASIC asks for the date first: ENTER (without one an empty line)
		return "", 60
	}
	return "", 0
}
