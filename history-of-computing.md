# How Computing Was Made

*A history from the first marks on matter to the web you use today. Read it in order. Every* ▶ *link opens that machine on its Bench, where you can use it, open it up, watch its wire, program it and trace it by hand. Links like* `v2` *open the same machine with one of the small improvements made before the next big leap. In the app, the back button returns you to the same paragraph.*

**One message runs through the whole history.** Someone wants to tell someone else something far away, and get an answer. Every machine here changed how that happens: who turns the words into a signal, what carries it, who routes it, where it waits, and who answers. At first people did every step, pressing marks into clay and carrying the tablets by hand. Then machines began to carry. Step by step, machines took over the encoding, then the routing, then the holding, and at last even the answering. One step never moved: understanding. It only works because both ends share the same code. In the app, your message travels with you. Start it on the Morse key, switch machines halfway through, and it carries on from where it was.

---

## 0. Marks on matter: people as the computers (tens of thousands of years ago to the 1790s)

Computing began with a person making a mark on matter. Bones notched tens of thousands of years ago, like the Lebombo and Ishango bones of Africa, are read by many as tallies: one cut for each day, or each animal. A notch is the simplest record there is. It stays after the moment that made it, and someone else can count it later.

▶ [M1 · Tally marks](bench:m1)

In Mesopotamia, small clay tokens stood for goods: a cone for a measure of grain, a disk for a sheep. Traders sealed tokens inside clay envelopes and pressed their shapes onto the outside, so the contents could be read without breaking the seal. Around 3200 BCE in Uruk, the pressed signs on their own became writing: **cuneiform**, wedge marks pressed into wet clay with a reed. The first writing was accounting, a record of who owed what. Later it carried letters too: clay tablets, sealed in clay envelopes, carried by messengers from city to city. Write, carry, read: the message's steps were there from the start, all done by people.

▶ [M2 · Clay tokens and cuneiform](bench:m2) · [`v1` tokens in a clay envelope](bench:m2@v1) · [`v2` signs pressed on the outside](bench:m2@v2) · [`v3` cuneiform on tablets](bench:m2@v3)

Marks that people recognized over time grew into scripts. Egyptian scribes wrote with ink on papyrus. Around 1050 BCE the Phoenicians used a short **alphabet**, a sign for each sound, which the Greeks later gave vowels; most alphabets today descend from it. In China, paper was made from plant fiber, traditionally credited to Cai Lun around 105 CE, and its making spread west through the Islamic world to Europe. Each step made marks lighter to carry and quicker to make, but it was still a hand making one mark at a time.

Knowledge was kept by copying. Libraries like Alexandria's held scrolls, and for centuries, monks in monasteries copied books by hand in their scriptoria, letter by letter. Monasteries also **computed**: the medieval word *computus* meant calculating the date of Easter from the cycles of the sun and moon, which the monk Bede set out in 725 in *The Reckoning of Time*. To keep the hours of prayer through the night, many monasteries kept **water clocks**, where water dripping at a steady rate marked time.

▶ [M3 · Ink, the alphabet, and the copied book](bench:m3) · [`v1` papyrus scroll](bench:m3@v1) · [`v2` the monastery scriptorium](bench:m3@v2)

▶ [M4 · Computus and the water clock](bench:m4)

People also built tools to help the hand calculate. Counting boards and abacuses, from Mesopotamia to Rome to China, held numbers as pebbles or beads in columns, so a person could add by moving them. Around 820 in Baghdad, al-Khwarizmi wrote out step-by-step methods for calculating with the Hindu numerals, including zero, where each digit's position gives its value. His name became the word **algorithm**, and Fibonacci's *Liber Abaci* (1202) brought those numerals to Europe.

▶ [M5 · The abacus and written arithmetic](bench:m5) · [`v1` counting board](bench:m5@v1) · [`v2` place-value arithmetic on paper](bench:m5@v2)

Around 1450 in Mainz, Johannes Gutenberg printed with movable metal type (Bi Sheng in China had made movable type from clay four centuries earlier). Copying, which had taken a scribe months per book, became a press run. The same marks could reach thousands of people at once.

▶ [M6 · The printing press](bench:m6)

Calculation turned into printed tables. John Napier's **logarithms** (1614) turned multiplying into adding, and tables of them, and the slide rule built on them, carried navigators and engineers for three centuries. Blaise Pascal (1642) and Gottfried Leibniz (1670s) built gear-driven calculating machines that added and multiplied. Leibniz also worked out arithmetic in **binary**, with only 0 and 1, and published it in 1703. And in the 1790s in France, Gaspard de Prony organized a huge table project like a factory: a few mathematicians chose the formulas, a few more turned them into steps of plain addition, and dozens of workers (by one account, many of them out-of-work hairdressers) did the additions by hand. The word **computer** meant a person who did that work, and it kept meaning a person until the 1940s.

▶ [M7 · Logarithms, tables and human computers](bench:m7) · [`v1` Napier's tables](bench:m7@v1) · [`v2` the slide rule](bench:m7@v2) · [`v3` Prony's table factory](bench:m7@v3)

▶ [M8 · Pascal's and Leibniz's calculators, and binary](bench:m8) · [`v1` the Pascaline, 1642](bench:m8@v1) · [`v2` Leibniz's stepped reckoner](bench:m8@v2) · [`v3` binary arithmetic, 1703](bench:m8@v3)

Through all of this, every record was made by a hand pressing, cutting or drawing one mark at a time, and every message was carried by someone walking or riding. The next chapters are about letting something other than a hand make the mark.

---

## 1. Signals before electricity (1790s)

For most of history, a message moved as fast as the person or horse carrying it. In revolutionary France, the brothers Chappe changed that with towers. Each tower stood on a hill within telescope sight of the next, and on top was a beam with two movable arms. An operator set the arms into a position, the next tower's operator saw it through a telescope and copied it, and the message passed along the line tower by tower. Positions stood for letters, or for page and line numbers in a shared codebook, so a few positions could carry whole sentences. Paris could hear from Lille in minutes.

▶ [A1 · The optical telegraph](bench:a1)

Three things in this machine come back again and again. A **code** stands between the message and the signal. Every **hop repeats** the signal fresh, so it doesn't fade over distance. And every hop needs a **person**. The towers also had hard limits: they only worked by day, in clear weather, and each hop cost a trained operator. The next two centuries are largely about removing those limits one by one.

---

## 2. Cards that tell a machine what to do (1804–1843)

Meanwhile, in the silk mills of Lyon, Joseph-Marie Jacquard solved a different problem. Weaving a pattern meant lifting a different set of threads for every row, and that used to need a helper calling out each row. Jacquard's loom read the pattern from a chain of punched cards instead: one card per row, and wherever there was a hole, a needle passed through and its hook lifted a thread. Change the cards, and the same loom wove a different picture. It was the first time a machine took its instructions from a store of holes.

▶ [C1 · The Jacquard loom](bench:c1)

In London, Charles Babbage was tired of the errors in printed tables of numbers, which navigators and engineers relied on. He saw that many tables could be built by adding alone (the method of differences) and designed the **Difference Engine** to do it with gear wheels, carrying from wheel to wheel with levers. Then he went much further. His **Analytical Engine** separated a **store** of numbers from a **mill** that operated on them, and took its instructions from punched cards borrowed from Jacquard. It could repeat a series of cards and choose what to do next based on a result.

▶ [C2 · Babbage's engines](bench:c2) · [`v1` Difference Engine No. 1](bench:c2@v1) · [`v2` Difference Engine No. 2](bench:c2@v2) · [`v3` the Analytical Engine](bench:c2@v3)

Ada Lovelace translated a paper about the Analytical Engine in 1843 and added notes three times its length. In Note G she laid out, step by step, how the engine could compute Bernoulli numbers: the first published program. She also saw that the engine could act on any symbols, not just numbers, if their rules could be written down. Neither engine was finished in Babbage's lifetime. In 1991 the Science Museum in London built Difference Engine No. 2 from his drawings, and it works.

---

## 3. Lightning on a wire (1837–1874)

Here is the jump. Until now, every mark in this history was made by a hand. From here on, electricity makes the mark. Electricity removed the towers' first limit. In 1837, Cooke and Wheatstone in Britain and Samuel Morse in America each built electric telegraphs. Morse's was the simplest: a battery, a **key** that closed the circuit, a long wire, and at the far end an electromagnet that pulled down an iron armature whenever current flowed. With Alfred Vail, he worked out a code of short and long presses, and in 1844 the line from Washington to Baltimore carried "What hath God wrought."

Long lines had a problem: the current grew weaker with every mile. The answer was the **relay**, a small electromagnet so sensitive that even a weak current could pull its light armature closed. That armature closed a second, local circuit with its own fresh battery, sending a strong signal onward. Remember the relay. It was born here as a repeater, and a hundred years later it will be the switch that computers are built from.

▶ [A2 · The electric telegraph and Morse code](bench:a2) · [`v1` the embossing register, 1844](bench:a2@v1) · [`v2` reading by ear with a sounder](bench:a2@v2) · [`v3` Edison's quadruplex, 1874](bench:a2@v3)

The first receivers embossed dots and dashes onto a moving paper strip. Operators soon noticed they could read the clicks by ear faster than they could read the strip, and the sounder, a device built to click loudly, became the standard. Then came ways to fit more onto one expensive wire: duplex, two messages in opposite directions at once, and in 1874 Edison's quadruplex, four messages on one wire.

People also wanted the machine to print the message itself, so no one had to decode it. Printing telegraphs stepped a type wheel one position per pulse until it reached the right letter, then struck the paper. The stock ticker brought prices into brokers' offices on narrow paper tape. But a stepping wheel had a weakness: lose a single pulse, and every letter after it came out wrong.

▶ [A3 · Printing telegraphs and the stock ticker](bench:a3)

Writing itself was being mechanized too. In 1874, the Remington company began selling the Sholes and Glidden **typewriter**, with the **QWERTY** layout still on keyboards today. By one long-told account the letters were arranged to keep the typebars from jamming; historians still argue over how much that drove it. The typewriter's habits went everywhere its keyboard went: a lever that returned the carriage to the left margin and turned the paper up one line, a shift for capitals, and the idea that a person composes by pressing one key per letter. The teleprinter's keyboard, and every keyboard after it, came from here.

▶ [A3b · The typewriter and QWERTY](bench:a3b)

---

## 4. A voice on the wire, and the end of the operator (1876–1891)

In 1876, Alexander Graham Bell's telephone carried something the telegraph never could: sound itself. A diaphragm moved with the voice, the current rose and fell in the same shape, and at the far end another diaphragm turned the current back into sound. It wasn't on and off anymore. It was a continuous wave.

▶ [B1 · The telephone](bench:b1)

Telephones needed connecting, so every line ran to a central office where an operator sat at a **switchboard**, plugged into the caller's line, asked who they wanted, and patched a cord to the other line. The operator was now the bottleneck, and could listen in.

▶ [B2 · The manual switchboard](bench:b2)

Almon Strowger, an undertaker in Kansas City, believed a rival's wife, a switchboard operator, was sending his customers to her husband. In 1891 he patented a switch that needed no operator. The caller's signal moved a **stepping selector**: pulses stepped a wiper up to a level, then around to a contact on that level. The first exchanges used push buttons to send the pulses. The **rotary dial** followed, and by letting a spring-driven dial run back, the caller sent exactly as many pulses as the digit. It was relays and ratchets counting: the first automatic switching, and the first machine that took a number and acted on it alone.

▶ [B3 · The Strowger exchange and the rotary dial](bench:b3) · [`v1` push-button calling](bench:b3@v1) · [`v2` the rotary dial](bench:b3@v2) · [`v3` banks of selectors for bigger exchanges](bench:b3@v3)

---

## 5. Machines that speak in codes (1874–1930s)

Morse code had letters of different lengths, which suited a human ear but not a machine. In 1874 the French engineer Émile Baudot gave every character a fixed pattern of **five** on/off units. Operators pressed five keys at once, like a piano chord, and a rotating **distributor** sent the five units down the line in a fixed order. A matching distributor at the far end turned in step and sorted the units back into a character for the printer. With several sectors on the distributor, several operators could share one wire, each getting a turn in every rotation. The unit of signaling speed, the **baud**, is named after him.

▶ [A4 · Baudot's code](bench:a4)

The hard part was keeping two spinning machines in perfect step across a country. The fix came with the **teleprinter**. Donald Murray reshaped Baudot's code to fit a typewriter keyboard, and by the 1910s, the Morkrum company (later Teletype) had made the key idea practical: **start-stop**. Each character began with a start signal and ended with a stop signal. The receiver woke on the start, made one turn to read the five units, and stopped to wait for the next. It no longer had to stay in step forever, only for one character. Every serial port since has used the same framing.

The teleprinter also brought **paper tape**: a message could be punched offline as rows of five holes, checked, and then sent at full machine speed. By the 1930s, Telex networks let teleprinters dial each other, like telephones for text. Murray's code was standardized internationally as ITA2.

▶ [A5 · The teleprinter, start-stop and paper tape](bench:a5) · [`v1` Murray's code](bench:a5@v1) · [`v2` start-stop](bench:a5@v2) · [`v3` the Teletype Model 15 and Telex](bench:a5@v3)

---

## 6. Counting a nation (1890–1950s)

The 1880 US census took years to count by hand, and the population was growing faster than the clerks could tally. Herman Hollerith borrowed the punched card and added electricity. Each person became one card, with a hole for each answer. A clerk set the card in a press, and a plate of spring-loaded pins came down. Wherever there was a hole, a pin passed through into a cup of mercury, closing a circuit that advanced a dial counter by one. The 1890 census was counted in a fraction of the time.

▶ [C3 · Hollerith's tabulator](bench:c3) · [`v1` the hand-fed press, 1890](bench:c3@v1) · [`v2` automatic card feeding](bench:c3@v2) · [`v3` the 1906 tabulator with a wiring panel](bench:c3@v3)

In 1911 Hollerith's company merged into a larger firm, which renamed itself IBM in 1924. For the next forty years, businesses ran on **unit record** machines: card punches, sorters, collators and tabulators, each doing one job on stacks of 80-column cards. What a tabulator did was set by a **plugboard**: wires connecting card columns to counters and print positions. To change the job, you swapped the board. Programming meant wiring.

▶ [C4 · Plugboard accounting machines](bench:c4)

---

## 7. Logic becomes a circuit (1847–1941)

In 1847 and 1854, the English mathematician George Boole showed that logic could be written as algebra on two values, true and false, using AND, OR and NOT. For ninety years it was a curiosity of mathematics.

▶ [D1 · Boole's algebra](bench:d1)

In 1936, Alan Turing, trying to pin down exactly what "computing" means, imagined a clerk working with a pencil on an endless strip of paper divided into squares. The clerk reads one square, consults a short table of rules based on their current state of mind, writes a symbol, moves one square, and changes state. Turing showed that a single such machine, given the right table on its tape, could imitate any other. His "computer" was a picture of a person working by hand, and it became the definition of what any computer can do.

▶ [D1b · Turing's machine](bench:d1b)

The next year, a 21-year-old Claude Shannon wrote a master's thesis showing that the relay circuits filling telephone exchanges were Boolean algebra in metal. Switches in series formed AND, switches in parallel formed OR, and a relay contact that opened when powered formed NOT. Any logic could be built from relays, and any relay circuit could be simplified on paper. The telegraph's repeater and Strowger's switch had become the parts of thought.

▶ [D2 · Shannon: relays compute logic](bench:d2)

That same year, 1937, George Stibitz at Bell Labs took two relays, flashlight bulbs and strips cut from a tobacco tin, and built a binary adder on his kitchen table: the "Model K." It added two bits. Chain such adders together, and you can add numbers of any length.

▶ [D3 · Stibitz's relay adder](bench:d3)

The telephone company kept improving its switches too. **Crossbar** exchanges from 1938 separated deciding from connecting: relay registers stored the dialed number, a relay "marker" found a free path through a grid, and only then were the crosspoints closed. A brain that decides, apart from the parts that act.

▶ [B4 · The crossbar switch](bench:b4)

In Berlin, working mostly alone, Konrad Zuse built a series of programmable calculators. His Z1 (1938) was entirely mechanical: thin sliding metal plates. The Z2 added relays. The **Z3** (1941) was a working programmable relay computer that used binary floating-point numbers and read its program from punched film. In America, Howard Aiken and IBM built the **Harvard Mark I** (1944), a 15-meter electromechanical calculator, programmed by punched paper tape, that ran for fifteen years.

▶ [D4 · Relay computers](bench:d4) · [`v1` Z1, mechanical](bench:d4@v1) · [`v2` Z3, relays](bench:d4@v2) · [`v3` the Harvard Mark I](bench:d4@v3)

---

## 8. War and the electronic switch (1918–1946)

A relay takes milliseconds to move. A vacuum tube, with no moving parts, switches in microseconds. In 1918, Eccles and Jordan connected two tubes so each held the other off: the **flip-flop**, a circuit that holds one bit for as long as it has power. Chain flip-flops together and they count.

▶ [D5 · Vacuum tubes and the flip-flop](bench:d5)

During the Second World War, British codebreakers at Bletchley Park faced German messages encrypted by the Lorenz machine, which worked on **teleprinter code**: the same five-unit code from chapter 5. Tommy Flowers, a Post Office telephone engineer, built **Colossus** (1943–44) with about 1,600 tubes, later 2,400. It read the intercepted message from a loop of paper tape by light, at 5,000 characters a second, counted statistical patterns for each possible wheel setting, and pointed the codebreakers to the likeliest one. It was kept secret until the 1970s.

▶ [D6 · Colossus](bench:d6)

In Philadelphia, ENIAC (1945) was built to compute artillery tables: about 17,500 tubes, working in decimal, with numbers held in ring counters of flip-flops. It was fast, but its program was its wiring. Six women (Kay McNulty, Betty Jennings, Betty Snyder, Marlyn Wescoff, Fran Bilas and Ruth Lichterman) programmed it by setting switches and plugging cables between its units. A new problem could take days to set up and seconds to run.

▶ [D7 · ENIAC](bench:d7)

---

## 9. The program moves into memory (1945–1956)

The fix was to stop wiring programs and store them. In June 1945, John von Neumann wrote up the plan for ENIAC's successor, EDVAC: keep the **program in the same memory as the data**, as numbers. The machine fetches an instruction, decodes it, executes it, and moves on to the next. Every computer since runs that cycle.

On 21 June 1948 in Manchester, the **Baby** ran the first stored program. Its memory was a Williams tube, a cathode-ray tube holding bits as charged dots on its face, so you could literally watch its 32 words of memory as patterns of dots. Its first program searched for the highest factor of 2¹⁸ and ran for 52 minutes. A year later at Cambridge, Maurice Wilkes' **EDSAC** became the first stored-program computer in regular use, with a small built-in loader, the "initial orders," that read programs from paper tape.

▶ [E1 · The stored program](bench:e1) · [`v1` the Manchester Baby, 1948](bench:e1@v1) · [`v2` EDSAC, 1949](bench:e1@v2) · [`v3` the Ferranti Mark 1, sold commercially in 1951](bench:e1@v3)

Memory was the hardest part. EDSAC stored bits as pulses of sound traveling down tubes of mercury, re-sent each time they reached the end: memory as a loop in time, where you waited for your bit to come around. Drums spun magnetized surfaces under read heads. Then at MIT, Jay Forrester's team built **magnetic core** memory for the Whirlwind computer (1953): thousands of tiny ferrite rings strung on a grid of wires, each holding one bit in the direction of its magnetism. Core was fast, reliable, and kept its data with the power off. Reading a bit erased it, so every read was followed by a write. Core was the main memory of most computers until the 1970s.

▶ [E2 · Memory technologies](bench:e2) · [`v1` mercury delay line](bench:e2@v1) · [`v2` Williams tube](bench:e2@v2) · [`v3` drum](bench:e2@v3) · [`v4` magnetic core](bench:e2@v4)

Computers also needed somewhere to keep large amounts of data. **UNIVAC I** (1951), the first commercial computer in the US, delivered to the Census Bureau, stored data on reels of **magnetic tape**. In 1952 it famously predicted Eisenhower's landslide on television, from early returns. Tape had to be read in order, so finding one record meant winding past all the others. In 1956, IBM's **RAMAC** introduced the **disk**: fifty spinning platters with an arm that could jump to any track, holding five million characters. For the first time, a machine could reach any record directly.

▶ [E4 · Magnetic tape and the first disk](bench:e4) · [`v1` UNIVAC's tape, 1951](bench:e4@v1) · [`v2` IBM RAMAC's disk, 1956](bench:e4@v2)

---

## 10. The transistor, and talking to the machine in words (1947–1964)

In December 1947 at Bell Labs, John Bardeen, Walter Brattain and William Shockley made the **transistor**: a solid switch, with no vacuum and no glowing filament, smaller, cooler and longer-lasting than any tube. A decade later, Jack Kilby at Texas Instruments and Robert Noyce at Fairchild put several transistors and their wiring on one piece of silicon: the **integrated circuit**. The same NAND gate went from a row of relays, to a few tubes, to a speck on a chip.

▶ [E3 · The transistor and the integrated circuit](bench:e3)

Programmers still had to give the machine numbers. On a minicomputer's **front panel**, you set a row of toggle switches to an address, pressed Load, set the switches to an instruction, pressed Deposit, and repeated, word by word. Usually you toggled in only a tiny loader, which then read the real program from paper tape.

▶ [F1 · Front panels and machine code](bench:f1)

Writing instructions as names instead of numbers came early. EDSAC's initial orders already accepted single letters for operations, and turned decimal addresses into binary as they loaded. The **assembler** grew from there: a program that turned short names like `ADD` into machine code, kept track of where each label landed, and printed a **listing** of every line beside its address and code. Engineers read those listings by hand, with a pen, to find bugs.

▶ [F2 · The assembler](bench:f2) · [`v1` EDSAC's initial orders](bench:f2@v1) · [`v2` a two-pass assembler with labels](bench:f2@v2)

Large computers cost so much that they could never sit idle while a person thought, so they ran in **batch**. You typed your program onto cards at a keypunch, one line per card, handed the deck to an operator, and came back hours later for a printout. One typo cost another full wait. In 1957 IBM released **FORTRAN**, which let scientists write formulas instead of machine code, and doubters were won over when its compiled code turned out nearly as fast as hand-written assembly.

▶ [F3 · Batch processing, punched cards and FORTRAN](bench:f3)

Every model of computer still had its own instructions, so moving to a new machine meant rewriting everything. In April 1964, IBM announced **System/360**: a whole family of machines, small to large, that all ran the same programs. It also set the size of a character at eight bits, the **byte**, and made it the unit of memory addresses, which nearly every computer has used since.

▶ [F4 · IBM System/360 and the byte](bench:f4)

---

## 11. Wanting the machine to answer now (1950s–1963)

Not everyone accepted waiting. Whirlwind had been built to answer in **real time**, and its successor, the SAGE air-defense network, had operators watching radar tracks on round screens and pointing at targets with a **light gun**. The screen drew each point in turn, very fast, and when the beam passed under the gun's photocell, the computer knew which point it had just drawn.

▶ [G1 · Whirlwind, SAGE and the light gun](bench:g1)

Transistors made machines small and cheap enough for one person to sit at directly. At MIT, the TX-0 and then DEC's **PDP-1** became playgrounds for students who called themselves hackers, and in 1962 they wrote **Spacewar!**: two ships circling a star, pulled by its gravity, played on the round screen with homemade control boxes.

▶ [G2 · TX-0, PDP-1 and Spacewar!](bench:g2)

In 1963 Ivan Sutherland's **Sketchpad**, on the TX-2, let a person draw on the screen with a light pen. Shapes kept their rules (lines stayed parallel, copies followed their master) even as you moved them. It was the beginning of graphical interfaces.

▶ [I2 · Sketchpad and the light pen](bench:i2)

---

## 12. Sharing one machine (1961–1969)

Batch was wasteful in a different way: the machine was busy, but people sat waiting. **Time-sharing** fixed that. In 1961 at MIT, Fernando Corbató's team demonstrated **CTSS**: several users at several typewriter terminals, all connected to one computer. A clock interrupted the machine dozens of times a second, and each time, a **scheduler** saved the current user's work and gave the machine to the next. It switched so fast that each person felt they had the computer to themselves.

This is where the two great lines of this history meet. The message machine, the teleprinter, became the **terminal**, and the calculating machine became the shared **center**.

Once many people shared one machine, they began leaving each other messages on it. Around 1965, CTSS gained a **MAIL** command: write a message, and it waits in the other person's file until they log in. It was among the first electronic mail, though only between people on the same computer.

▶ [G3 · CTSS: time-sharing](bench:g3) · [`v1` the 1961 demonstration](bench:g3@v1) · [`v2` CTSS in daily service](bench:g3@v2)

The terminals needed a common language. **ASCII** (1963) gave every machine the same 7-bit code: 128 characters, including controls like carriage return, line feed and bell. Lowercase letters were added in the revisions that followed. Carriage return and line feed are separate characters because a typewriter needed two separate motions to start a new line, and every line of web and email traffic still ends with those two bytes today.

▶ [A6 · ASCII](bench:a6) · [`v1` 1963, capitals only](bench:a6@v1) · [`v2` 1967, with lowercase](bench:a6@v2)

The cheap terminal that won was Teletype's **Model 33** (1963): an ASCII teleprinter, capitals only, printing ten characters a second onto a roll of paper, with a paper tape punch and reader on its side. The computer **echoed** every keystroke back to be printed. It was loud, slow and everywhere.

▶ [A7 · The Teletype Model 33](bench:a7) · [`v1` KSR, keyboard only](bench:a7@v1) · [`v2` ASR, with tape punch and reader](bench:a7@v2)

People could also reach a computer from far away. The **Bell 103** modem (1962) turned bits into pairs of tones, at 300 bits a second, so they could travel over an ordinary phone line. Early modems were acoustic couplers: you pressed the phone's handset into rubber cups.

▶ [H5 · Modems over the phone line](bench:h5)

MIT, Bell Labs and General Electric then set out to build **Multics** (from 1965), a "computer utility" that would be always on, shared like electricity. It brought the hierarchical file system (directories inside directories), careful protection between users, and much more. It was ambitious and slow to arrive, and in 1969 Bell Labs pulled out.

▶ [G4 · Multics](bench:g4)

At the same time, a different idea about networks was forming. In the early 1960s, Paul Baran at RAND and Donald Davies in Britain separately proposed cutting messages into small **packets** that travel independently through a mesh of nodes, each node storing and forwarding them. Unlike a telephone circuit, such a network could lose nodes and keep working.

▶ [H1 · Packet switching](bench:h1)

And on 9 December 1968, Douglas Engelbart's team gave a 90-minute live demonstration showing the **mouse**, windows, linked text, shared editing and video calls: most of what personal computing would become.

▶ [I3 · Engelbart's mouse and the 1968 demo](bench:i3)

---

## 13. Unix and the network (1969–1975)

Two Bell Labs researchers who had worked on Multics, Ken Thompson and Dennis Ritchie, started over small. In 1969, on a spare PDP-7, Thompson wrote a simple file system and operating system, and they soon moved it to a PDP-11. They called it **Unix**. Its terminals were Model 33s, which is why its commands are so short (`ls`, `cp`, `rm`, `ed`): every letter cost paper and time. Everything was a file, even the terminals, which appeared as `/dev/tty` (from teletype). From the first edition, `mail` left a message in another user's mailbox file, and `write` printed it straight onto their terminal if they were logged in. Small programs did one thing each, and in 1973 **pipes** let the output of one flow straight into the next. That same year, Unix was rewritten in Ritchie's new language, **C**, so it could move to other machines.

▶ [G5 · Unix](bench:g5) · [`v1` First Edition, 1971](bench:g5@v1) · [`v3` Third Edition, with pipes, 1973](bench:g5@v3) · [`v4` Fourth Edition, rewritten in C, 1973](bench:g5@v4) · [`v6` Sixth Edition, 1975](bench:g5@v6) · [`v7` Seventh Edition, 1979](bench:g5@v7)

As programs grew, people needed to keep track of every change. In 1972, Marc Rochkind at Bell Labs wrote **SCCS**, the Source Code Control System. It kept every version of a file woven into one history file, let one person lock a file while editing it, and could rebuild any old version exactly.

▶ [G6 · SCCS](bench:g6)

In 1969, the same year Unix began, ARPANET connected its first computers. Each site had a small dedicated computer, an **IMP**, to handle the packets. On 29 October, UCLA tried to log into the machine at Stanford Research Institute. The "L" arrived, the "O" arrived, and then the system crashed. The first message across the internet's ancestor was "LO."

▶ [H2 · ARPANET](bench:h2)

In 1971, Ray Tomlinson sent the first email between computers on ARPANET and picked the **@** sign to separate a person from their machine.

At Intel, the same year brought two chips. The **4004** put a whole processor on a single chip, first for a calculator. And the **1702 EPROM** held a program you could write electrically and erase by shining ultraviolet light through a quartz window on top of the chip. Engineers burned a program, tested it, erased it under a UV lamp, and burned it again.

▶ [J1 · The microprocessor](bench:j1) · [`v1` the 4004, 1971](bench:j1@v1) · [`v2` the 8008, 1972](bench:j1@v2) · [`v3` the 8080, 1974](bench:j1@v3)

▶ [J2 · The UV-erasable EPROM](bench:j2)

At Xerox PARC in 1973, two inventions arrived together. Bob Metcalfe's **Ethernet** put every machine on one shared cable. Anyone could send when the cable was quiet, and if two sent at once, both noticed the collision, waited a random time and tried again. And the **Alto** was a personal computer with a **bitmapped** screen, where every pixel was a bit in memory, plus a mouse, overlapping windows and a laser printer.

▶ [H3 · Ethernet](bench:h3) · [`v1` the experimental 3 Mbit/s Ethernet, 1973](bench:h3@v1) · [`v2` 10 Mbit/s Ethernet, 1980](bench:h3@v2)

▶ [I4 · The Xerox Alto](bench:i4) · [`v1` the Alto, 1973](bench:i4@v1) · [`v2` the Xerox Star, 1981](bench:i4@v2)

---

## 14. One internet, glass screens and personal machines (1974–1985)

ARPANET was one network; there were soon many. In 1974, Vint Cerf and Bob Kahn described how to join different networks into one internet. Their protocol was later split in two: **IP**, which carries packets from network to network with no promises, and **TCP**, which gives two programs a reliable stream by numbering every byte, acknowledging what arrives and resending what's lost. On 1 January 1983, ARPANET switched over to TCP/IP for good.

▶ [H4 · TCP/IP](bench:h4) · [`v1` the 1974 design](bench:h4@v1) · [`v2` TCP and IP split, 1978](bench:h4@v2) · [`v3` the switch on 1 January 1983](bench:h4@v3)

Unix machines that weren't on ARPANET built their own network out of phone calls. With **UUCP** (1978–79), they dialed each other at night, when calls were cheap, and passed along mail and files. Mail addresses spelled out the path: `host1!host2!user`. **Usenet** (1979–80) spread discussion posts from machine to machine the same way.

▶ [H6 · Email, UUCP and Usenet](bench:h6)

Paper terminals gave way to **glass** ones. DEC's VT05 (1970) and VT52 (1975) put text on a screen, and the **VT100** (1978) set the standard for **escape sequences**: codes starting with the ESC character that told the terminal to move the cursor, clear the screen or highlight text. Full-screen editors like `vi` became possible.

▶ [I1 · Video terminals](bench:i1) · [`v1` VT05](bench:i1@v1) · [`v2` VT52](bench:i1@v2) · [`v3` VT100](bench:i1@v3)

In January 1975, the **Altair 8800** appeared on the cover of *Popular Electronics*: an 8080 kit computer with a front panel of switches and lights, like the minicomputers before it, but cheap enough for a hobbyist. Bill Gates and Paul Allen wrote its BASIC. Personal computing had begun.

▶ [J3 · The Altair 8800](bench:j3)

At Berkeley, Unix grew into **BSD**, and in 1983 **4.2BSD** brought TCP/IP into the Unix kernel itself, with **sockets**: a network connection that a program could read and write like a file. Unix and the internet became one thing.

▶ [H7 · Sockets: Unix meets TCP/IP](bench:h7)

Letters on screens changed too. A VT100 drew each character from a small grid of dots stored in a chip, the same grid at every size. The Alto drew text from **bitmap fonts**, so a screen could show different typefaces, but each size still had to be drawn dot by dot. In January 1984, Apple's **Macintosh** brought the bitmapped screen, the mouse and windows to people who'd never touched a computer, with its drawing code, QuickDraw, putting every shape and letter into screen memory. The same year, Adobe's **PostScript** described each letter as an **outline**: curves that could be filled at any size, smooth at every one. Apple's LaserWriter (1985) printed with it, and desktop publishing began. The code that turns "draw this letter here" into bits in screen memory is the ancestor of every graphics driver since.

▶ [I6 · Fonts, the Macintosh and PostScript](bench:i6) · [`v1` character ROM grids](bench:i6@v1) · [`v2` bitmap fonts](bench:i6@v2) · [`v3` outline fonts with PostScript](bench:i6@v3)

---

## 15. The room in 1986

In 1982, Sun Microsystems shipped its first **workstation**: Unix on a desk, with a bitmapped screen, a mouse and Ethernet, and by 1983 windows and TCP/IP built in. Its **NFS**, built in 1984 and shipped in 1985, let files on one machine appear on another. Sun's slogan was "the network is the computer."

▶ [I5 · Sun workstations](bench:i5)

So picture a lab in 1986. Five people share one Unix machine, a VAX running 4.3BSD, each at a VT100-style terminal. One person has a Sun workstation, with windows, a mouse and mail. Their project lives in SCCS. They send each other mail on the VAX, and at night the machine dials out over UUCP to pass mail to other universities. When everyone runs a compile at once, everyone's compile slows down, so people get coffee while they wait. Someone prints their code with `lpr` to read it on paper, with a pen. A race bug, where an interrupt slipped in halfway through an update, is found the old way: walking the state line by line on paper. At night the room empties, and whoever's left has the whole machine to themselves, and the compiles fly.

Every part of that room came from somewhere in this history. The terminal is the teleprinter. Its framing is start-stop. Its letters are ASCII. Its echo is the Model 33's. The scheduler sharing the machine is CTSS's. The files, the pipes and the short commands are Unix's. The cable is Ethernet, carrying TCP/IP. The Sun's windows are the Alto's. The relays have become transistors on chips, but the logic is still Shannon's, the cycle is still the Baby's, and the punched holes have become bits on a disk.

▶ [Z · The 1986 lab](bench:z)

---

## 16. Names and the Web (1983–1993)

By the early 1980s, every machine on the internet had a numeric address, and a single file listing every name and number was copied around by hand. It couldn't keep up. In 1983, Paul Mockapetris designed the **Domain Name System**: names arranged in a tree (`.com`, `.edu`, then each organization's own part), with each part answered by its own server. To find `info.cern.ch`, you ask the root who knows `.ch`, ask that server who knows `cern.ch`, and ask that one for `info`. A message could now be sent to a name, and the name could move to a new machine without anyone else changing anything.

▶ [H8 · DNS: names instead of numbers](bench:h8)

In March 1989, Tim Berners-Lee, at the CERN physics lab in Geneva, proposed a way to link documents across the internet. By the end of 1990 he had the pieces running, and in August 1991 he announced them publicly. A **URL** names a document anywhere. **HTML** writes a page with links in it. And **HTTP** fetches it: the browser opens a socket to the server and sends one line of plain ASCII text, `GET /page`, ending with carriage return and line feed, the typewriter's two motions. The server answers with the page. In 1993, NCSA's **Mosaic** browser showed pictures inside pages, and the Web spread to everyone; by then a request was a few lines, `GET /page HTTP/1.0` and more, each ending the same way, and the server answered with a few lines of text before the page.

▶ [H9 · The Web](bench:h9) · [`v1` CERN's first web, 1991](bench:h9@v1) · [`v2` Mosaic, with images in the page, 1993](bench:h9@v2)

Now a message didn't even have to be sent. It could be put up once, at a name, and anyone could come and read it.

---

## 17. The same message now

Today, the message you started at the telegraph key goes like this. You press keys on a glass screen (the typewriter's layout, still QWERTY). Each letter becomes a number (ASCII, grown into Unicode so every language fits). An app hands the bytes to the operating system (a descendant of Unix), which writes them to a socket (BSD's). They're sealed by encryption, numbered by TCP (Cerf and Kahn's), wrapped in IP packets, and sent by radio over Wi-Fi to a router, then across many more routers, each receiving and resending, like Chappe's towers. DNS turned the server's name into its address. The server holds the message in RAM, writes it to disk, and pushes it to the other person's phone, where a font draws each letter as outlines filled into pixels (PostScript's idea) by a graphics chip and its driver. They read it, and the same code on both ends lets them understand.

▶ [N · Now: the stack today](bench:n)

---

## 18. What carried through

Read in order, a few patterns run through the whole history:

- **It started as one mark at a time, made by a hand.** A notch, a wedge in clay, a letter in ink. Electricity took over making the mark, and machines took over more and more of the steps, but a record is still marks laid down in order.
- **Every hop repeats the signal fresh.** Chappe's towers, the telegraph relay, the IMP and the router all receive, then resend.
- **A code stands between the meaning and the signal.** Positions, Morse, Baudot, ITA2, ASCII, bytes. A fixed-size code is what let machines take over from people.
- **Holes became instructions.** Jacquard's cards, Hollerith's cards, the plugboard, paper tape, and finally the stored program: the instructions moved from outside the machine to inside it.
- **The switch kept getting smaller, but its logic stayed the same.** Relay, tube, transistor, integrated circuit: the same AND, OR and NOT.
- **Waiting pushed each leap.** Waiting for the operator gave the automatic exchange. Waiting for rewiring gave the stored program. Waiting for batch gave time-sharing. Waiting for the whole machine gave the personal computer.
- **Sharing came before owning.** One wire shared by turns (Baudot), one machine shared by turns (CTSS), one cable shared by listening (Ethernet). Only later did each person get their own machine, and then those machines were joined again by the network.
- **The message kept its steps, and people handed them to machines.** Writing, encoding, sending, routing, holding, delivering and even replying moved from people into machines. Understanding stayed with the people at each end, and only works because both share the code.
- **People worked it out by hand first.** From Lovelace's table and Turing's clerk to the listings read with a pen in 1986, the machine was understood on paper before it was trusted to run.

---

## Further reading

- Charles Petzold, *Code: The Hidden Language of Computer Hardware and Software*, 2nd edition (2022).
- Noam Nisan and Shimon Schocken, *The Elements of Computing Systems* ("Nand to Tetris").
- John Lions, *Lions' Commentary on UNIX 6th Edition* (1977).
- The Computer History Museum's online collections and oral histories.
- SIMH, to run the real machines: PDP-8, PDP-11, VAX and more.
