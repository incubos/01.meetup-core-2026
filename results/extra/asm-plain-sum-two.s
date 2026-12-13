+0x0: nop 
+0x4: sub x9, sp, #0x14, lsl #12
+0x8: str xzr, [x9]
+0xc: sub sp, sp, #0x30
+0x10: stp x29, x30, [sp, #0x20]
+0x14: ldr w8, #+0x1b4
+0x18: ldr w9, [x28, #0x20]
+0x1c: cmp x8, x9
+0x20: b.ne #+0x1a0
+0x24: ldr w29, [x1, #0x10]
+0x28: add x3, x27, x29, lsl #3
+0x2c: ldr w17, [x3, #0xc]  ; implicit exception: dispatches to +0x180
+0x30: cbz w17, #+0x148
+0x34: sxtw x10, w17
+0x38: add x11, x10, #1
+0x3c: and x11, x11, #0xfffffffffffffffe
+0x40: sxtw x11, w11
+0x44: sub x12, x11, #2
+0x48: sub x11, x11, #1
+0x4c: cmp x12, x10
+0x50: b.hs #+0x150
+0x54: cmp w17, #1
+0x58: b.ls #+0x150
+0x5c: cmp x11, x10
+0x60: b.hs #+0x150
+0x64: mov w8, #0x7ffffffe
+0x68: cmp w17, w8
+0x6c: b.gt #+0x168
+0x70: sub w10, w17, #6
+0x74: ldr x6, [x3, #0x10]
+0x78: mov w12, #2
+0x7c: ldr x13, [x3, #0x18]
+0x80: cmp w10, #2
+0x84: b.le #+0x108
+0x88: mov w11, #0x1f40
+0x8c: sub w15, w17, w12
+0x90: cmp w10, w12
+0x94: sub w14, w15, #6
+0x98: csel w14, wzr, w14, lt
+0x9c: mov w8, #0x1f40
+0xa0: cmp w14, w8
+0xa4: csel w14, w11, w14, hi
+0xa8: add w4, w14, w12
+0xac: nop 
+0xb0: add x14, x3, w12, sxtw #3
+0xb4: ldp x15, x16, [x14, #0x10]
+0xb8: ldp x0, x1, [x14, #0x20]
+0xbc: ldr x2, [x14, #0x30]
+0xc0: add x13, x13, x16
+0xc4: ldr x16, [x14, #0x38]
+0xc8: add x15, x6, x15
+0xcc: ldr x5, [x14, #0x48]
+0xd0: add x15, x15, x0
+0xd4: add x13, x13, x1
+0xd8: ldr x14, [x14, #0x40]
+0xdc: add x15, x15, x2
+0xe0: add x13, x13, x16
+0xe4: add w12, w12, #8
+0xe8: add x6, x15, x14
+0xec: add x13, x13, x5
+0xf0: cmp w12, w4
+0xf4: b.lt #+0xb0
+0xf8: ldr x14, [x28, #0x30]  ; ImmutableOopMap {c_rarg3=Oop }
    ;*goto {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.cpu.VectorSumBench::twoSums@41 (line 75)
+0xfc: ldr wzr, [x14]  ;   {poll}
+0x100: cmp w12, w10
+0x104: b.lt #+0x8c
+0x108: cmp w12, w17
+0x10c: b.ge #+0x12c
+0x110: add x10, x3, w12, sxtw #3
+0x114: ldp x10, x11, [x10, #0x10]
+0x118: add w12, w12, #2
+0x11c: add x13, x13, x11
+0x120: add x6, x6, x10
+0x124: cmp w12, w17
+0x128: b.lt #+0x110
+0x12c: add x0, x13, x6
+0x130: ldp x29, x30, [sp, #0x20]
+0x134: add sp, sp, #0x30
+0x138: ldr x8, [x28, #0x28]  ;   {poll_return}
+0x13c: cmp sp, x8
+0x140: b.hi #+0x194
+0x144: ret 
+0x148: mov x0, xzr
+0x14c: b #+0x130
+0x150: mov w1, #-0x92
+0x154: str w17, [sp]
+0x158: bl #<outside>  ; ImmutableOopMap {rfp=NarrowOop }
    ;*if_icmpge {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.cpu.VectorSumBench::twoSums@17 (line 75)
    ;   {runtime_call UncommonTrapBlob}
+0x15c: nop  ;   {post_call_nop}
+0x160: movk xzr, #0x274
+0x164: movk xzr, #0x100
+0x168: mov w1, #-0x9a
+0x16c: str w17, [sp]
+0x170: bl #<outside>  ; ImmutableOopMap {rfp=NarrowOop }
    ;*if_icmpge {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.cpu.VectorSumBench::twoSums@17 (line 75)
    ;   {runtime_call UncommonTrapBlob}
+0x174: nop  ;   {post_call_nop}
+0x178: movk xzr, #0x28c
+0x17c: movk xzr, #0x200
+0x180: mov w1, #-0xa
+0x184: bl #<outside>  ; ImmutableOopMap {}
    ;*arraylength {reexecute=0 rethrow=0 return_oop=0}
    ; - meetup.cpu.VectorSumBench::twoSums@16 (line 75)
    ;   {runtime_call UncommonTrapBlob}
+0x188: nop  ;   {post_call_nop}
+0x18c: movk xzr, #0x2a0
+0x190: movk xzr, #0x300
+0x194: adr x8, #+0x138  ;   {internal_word}
+0x198: str x8, [x28, #0x4c0]
+0x19c: b #<outside>  ;   {runtime_call SafepointBlob}
+0x1a0: mov x8, #0xc180  ;   {runtime_call Stub::method_entry_barrier}
+0x1a4: movk x8, #0x1fd4, lsl #16
+0x1a8: movk x8, #1, lsl #32
+0x1ac: blr x8
+0x1b0: b #+0x24
+0x1b4: udf #1  ;   {entry_guard}
