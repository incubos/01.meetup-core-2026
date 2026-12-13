+0x0: nop 
+0x4: sub x9, sp, #0x14, lsl #12
+0x8: str xzr, [x9]
+0xc: sub sp, sp, #0x70
+0x10: stp x29, x30, [sp, #0x60]
+0x14: ldr w8, #+0x2a0
+0x18: ldr w9, [x28, #0x20]
+0x1c: cmp x8, x9
+0x20: b.ne #+0x28c
+0x24: ldr w29, [x1, #0x10]
+0x28: add x10, x27, x29, lsl #3
+0x2c: ldr w17, [x10, #0xc]  ; implicit exception: dispatches to +0x26c
+0x30: movi v16.2d, #0000000000000000
+0x34: cbz w17, #+0x21c
+0x38: sxtw x11, w17
+0x3c: add x12, x11, #7
+0x40: and x12, x12, #0xfffffffffffffff8
+0x44: sxtw x12, w12
+0x48: sub w13, w17, #1
+0x4c: sub x14, x12, #2
+0x50: sub x15, x12, #4
+0x54: sub x16, x12, #6
+0x58: sub x12, x12, #8
+0x5c: sub x11, x11, #1
+0x60: tbnz w13, #0x1f, #+0x22c
+0x64: cmp w17, #1
+0x68: b.eq #+0x22c
+0x6c: cmp x12, x11
+0x70: b.hs #+0x22c
+0x74: cmp w13, #2
+0x78: b.ls #+0x22c
+0x7c: cmp x16, x11
+0x80: b.hs #+0x22c
+0x84: cmp w13, #4
+0x88: b.ls #+0x22c
+0x8c: cmp x15, x11
+0x90: b.hs #+0x22c
+0x94: cmp w13, #6
+0x98: b.ls #+0x22c
+0x9c: cmp x14, x11
+0xa0: b.hs #+0x22c
+0xa4: ldr q17, [x10, #0x40]
+0xa8: ldr q18, [x10, #0x10]
+0xac: ldr q19, [x10, #0x20]
+0xb0: ldr q20, [x10, #0x30]
+0xb4: mov w8, #0x7ffffff8
+0xb8: cmp w17, w8
+0xbc: b.gt #+0x24c
+0xc0: sub w12, w17, #0x18
+0xc4: add v18.2d, v16.2d, v18.2d
+0xc8: add v19.2d, v16.2d, v19.2d
+0xcc: add v20.2d, v16.2d, v20.2d
+0xd0: add v16.2d, v16.2d, v17.2d
+0xd4: mov w11, #8
+0xd8: cmp w12, #8
+0xdc: b.le #+0x1b0
+0xe0: mov w13, #0x7d00
+0xe4: sub w15, w17, w11
+0xe8: sub w14, w15, #0x18
+0xec: cmp w12, w11
+0xf0: csel w14, wzr, w14, lt
+0xf4: mov w8, #0x7d00
+0xf8: cmp w14, w8
+0xfc: csel w14, w13, w14, hi
+0x100: add w15, w14, w11
+0x104: nop 
+0x108: nop 
+0x10c: nop 
+0x110: add x14, x10, w11, sxtw #3
+0x114: ldr q17, [x14, #0x40]
+0x118: ldr q21, [x14, #0x10]
+0x11c: ldr q22, [x14, #0x30]
+0x120: ldr q23, [x14, #0x20]
+0x124: ldr q24, [x14, #0x80]
+0x128: add v19.2d, v23.2d, v19.2d
+0x12c: ldr q23, [x14, #0x50]
+0x130: add v16.2d, v17.2d, v16.2d
+0x134: add v17.2d, v21.2d, v18.2d
+0x138: ldr q18, [x14, #0x70]
+0x13c: ldr q21, [x14, #0x60]
+0x140: add v20.2d, v22.2d, v20.2d
+0x144: ldr q22, [x14, #0xc0]
+0x148: add v18.2d, v20.2d, v18.2d
+0x14c: add v19.2d, v21.2d, v19.2d
+0x150: ldr q20, [x14, #0xa0]
+0x154: ldr q21, [x14, #0x90]
+0x158: ldr q25, [x14, #0xb0]
+0x15c: add v17.2d, v23.2d, v17.2d
+0x160: add v16.2d, v24.2d, v16.2d
+0x164: ldr q23, [x14, #0x100]
+0x168: add v16.2d, v22.2d, v16.2d
+0x16c: add v17.2d, v21.2d, v17.2d
+0x170: ldr q21, [x14, #0xe0]
+0x174: add v22.2d, v25.2d, v18.2d
+0x178: ldr q24, [x14, #0xf0]
+0x17c: ldr q18, [x14, #0xd0]
+0x180: add v19.2d, v20.2d, v19.2d
+0x184: add v16.2d, v23.2d, v16.2d
+0x188: add v19.2d, v21.2d, v19.2d
+0x18c: add v18.2d, v18.2d, v17.2d
+0x190: add v20.2d, v24.2d, v22.2d
+0x194: add w11, w11, #0x20
+0x198: cmp w11, w15
+0x19c: b.lt #+0x110
+0x1a0: ldr x14, [x28, #0x30]  ; ImmutableOopMap {r10=Oop }
    ;*goto {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.cpu.VectorSumBench::fourVectorSums@115 (line 123)
+0x1a4: ldr wzr, [x14]  ;   {poll}
+0x1a8: cmp w11, w12
+0x1ac: b.lt #+0xe4
+0x1b0: cmp w11, w17
+0x1b4: b.ge #+0x1e8
+0x1b8: add x12, x10, w11, sxtw #3
+0x1bc: ldr q17, [x12, #0x10]
+0x1c0: ldr q21, [x12, #0x40]
+0x1c4: ldr q22, [x12, #0x20]
+0x1c8: ldr q23, [x12, #0x30]
+0x1cc: add v18.2d, v17.2d, v18.2d
+0x1d0: add v20.2d, v23.2d, v20.2d
+0x1d4: add v19.2d, v22.2d, v19.2d
+0x1d8: add v16.2d, v21.2d, v16.2d
+0x1dc: add w11, w11, #8
+0x1e0: cmp w11, w17
+0x1e4: b.lt #+0x1b8
+0x1e8: add v16.2d, v20.2d, v16.2d
+0x1ec: add v17.2d, v18.2d, v19.2d
+0x1f0: add v16.2d, v17.2d, v16.2d
+0x1f4: mov x10, xzr
+0x1f8: addp d17, v16.2d
+0x1fc: mov x0, v17.d[0]
+0x200: add x0, x0, x10
+0x204: ldp x29, x30, [sp, #0x60]
+0x208: add sp, sp, #0x70
+0x20c: ldr x8, [x28, #0x28]  ;   {poll_return}
+0x210: cmp sp, x8
+0x214: b.hi #+0x280
+0x218: ret 
+0x21c: mov v20.16b, v16.16b
+0x220: mov v19.16b, v16.16b
+0x224: mov v18.16b, v16.16b
+0x228: b #+0x1e8
+0x22c: mov w1, #-0x92
+0x230: str w17, [sp]
+0x234: str q16, [sp, #0x20]
+0x238: str q16, [sp, #0x30]
+0x23c: bl #<outside>  ; ImmutableOopMap {rfp=NarrowOop }
    ;*if_icmpge {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.cpu.VectorSumBench::fourVectorSums@42 (line 123)
    ;   {runtime_call UncommonTrapBlob}
+0x240: nop  ;   {post_call_nop}
+0x244: movk xzr, #0x358
+0x248: movk xzr, #0x100
+0x24c: mov w1, #-0x9a
+0x250: str w17, [sp]
+0x254: str q16, [sp, #0x20]
+0x258: str q16, [sp, #0x30]
+0x25c: bl #<outside>  ; ImmutableOopMap {rfp=NarrowOop }
    ;*if_icmpge {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.cpu.VectorSumBench::fourVectorSums@42 (line 123)
    ;   {runtime_call UncommonTrapBlob}
+0x260: nop  ;   {post_call_nop}
+0x264: movk xzr, #0x378
+0x268: movk xzr, #0x200
+0x26c: mov w1, #-0xa
+0x270: bl #<outside>  ; ImmutableOopMap {}
    ;*arraylength {reexecute=0 rethrow=0 return_oop=0}
    ; - meetup.cpu.VectorSumBench::fourVectorSums@41 (line 123)
    ;   {runtime_call UncommonTrapBlob}
+0x274: nop  ;   {post_call_nop}
+0x278: movk xzr, #0x38c
+0x27c: movk xzr, #0x300
+0x280: adr x8, #+0x20c  ;   {internal_word}
+0x284: str x8, [x28, #0x4c0]
+0x288: b #<outside>  ;   {runtime_call SafepointBlob}
+0x28c: mov x8, #0x180  ;   {runtime_call Stub::method_entry_barrier}
+0x290: movk x8, #0x27b8, lsl #16
+0x294: movk x8, #1, lsl #32
+0x298: blr x8
+0x29c: b #+0x24
+0x2a0: udf #1  ;   {entry_guard}
+0x2a4: udf #0
